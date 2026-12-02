import { test, expect, type Page } from '@playwright/test';
import { prisma } from '@tuheng/database';
import { nextLoginId } from '../../packages/infrastructure/src/organization-provisioning';
import { questionFields, choice } from '../question-bank-fixture';
import { draw } from './editor-controls';
import {
  login,
  button,
  post,
  confirmQuestion,
  assign,
  submit,
  shot,
  sample,
  mockQuestionModels,
  configureModels,
  removeTestBindings,
  tasks,
  actualModel,
} from './question-bank-v2-fixture';

test.use({ viewport: { width: 1440, height: 960 } });
let models: ReturnType<typeof mockQuestionModels>;
const modelIds: string[] = [];
test.beforeAll(async ({ browser }) => {
  test.setTimeout(180000);
  models = mockQuestionModels();
  await models.listen();
  await configureModels(browser, models.base, modelIds);
});
test.afterAll(async () => {
  try {
    if (modelIds.length) await removeTestBindings(modelIds);
  } finally {
    await models?.close();
  }
});
async function author(p: Page, title: string, format: string) {
  await login(p, 'teacher');
  await p.goto('/teacher/questions/new');
  await button(p, format).click();
  await p.getByLabel('题目名称').fill(title);
  await p.getByLabel('题目要求').fill('根据图示观察投影方向，完成本题。');
}
async function next(p: Page) {
  await p.getByRole('button', { name: /^下一步：预览/ }).click();
  await expect(p.getByRole('heading', { name: '教师终审确认' })).toBeVisible();
}
const library = (p: Page, s: string) =>
  p.getByRole('group', { name: '题库范围' }).getByRole('button', { name: new RegExp(s) });
async function draft(p: Page) {
  await button(p, '保存草稿').click();
  await expect(p.getByText('草稿已保存，可稍后继续。')).toBeVisible();
  await p.reload();
}

test('三级范围、组合筛选、跨教师查看复制与布置作业', async ({ page, browser }) => {
  const tag = Date.now().toString(),
    other = await browser.newPage();
  const seed = await prisma.user.findUniqueOrThrow({ where: { id: 'teacher' } });
  const email = 'peer-' + tag + '@tuheng.local';
  const peer = await prisma.$transaction(async (tx) =>
    tx.user.create({
      data: {
        name: '制图教研组教师',
        email,
        emailNormalized: email,
        emailVerifiedAt: new Date(),
        loginId: await nextLoginId(tx, 'T'),
        schoolId: seed.schoolId,
        passwordHash: seed.passwordHash,
        kind: 'TEACHER',
        realm: 'STAFF',
        roles: ['TEACHER'],
        mustChangePassword: false,
      },
    }),
  );
  try {
    await login(other, 'teacher', email);
    for (const s of ['PUBLIC', 'SCHOOL', 'PRIVATE'])
      await post(other, '/api/actions/question', {
        question: questionFields({
          title: '轮廓识读 ' + s + tag,
          chapter: '形体投影',
          visibility: s,
          questionFormat: 'CHOICE',
          objectivePayload: choice,
        }),
      });
    await login(page, 'teacher');
    await page.goto('/teacher/questions');
    await library(page, '共有题库').click();
    await page.getByLabel('关键词').fill(tag);
    await page.getByRole('combobox', { name: '章节', exact: true }).selectOption('形体投影');
    await page.getByRole('combobox', { name: '知识点', exact: true }).selectOption('point');
    await page.getByRole('combobox', { name: '题型', exact: true }).selectOption('FILL_BLANK');
    await expect(page.locator('.qb-list-row')).toHaveCount(0);
    await page.getByRole('combobox', { name: '题型', exact: true }).selectOption('CHOICE');
    await expect(page.locator('.qb-list-row')).toHaveCount(1);
    await page.getByRole('link', { name: '查看详情' }).click();
    await expect(page.getByText('标准答案', { exact: true })).toBeVisible();
    await page.goBack();
    await library(page, '学校题库').click();
    await page.getByLabel('关键词').fill(tag);
    await expect(page.locator('.qb-list-row')).toContainText('SCHOOL' + tag);
    await shot(page, 'library-school');
    await button(page, '复制为我的私有题').click();
    await library(page, '私有题库').click();
    await expect(page.locator('.qb-list-row')).toContainText('（副本）');
    await expect(page.getByText('轮廓识读 PRIVATE' + tag)).toHaveCount(0);
    await page.goto('/teacher/assignments/new');
    await page.getByLabel('作业标题').fill('投影识图专项 ' + tag);
    await page.getByLabel('开始时间（当前设备时区）').fill('2026-01-01T08:00');
    await page.getByLabel('截止时间（当前设备时区）').fill('2027-12-31T23:59');
    await page.getByRole('combobox', { name: '题型', exact: true }).selectOption('CHOICE');
    for (const s of ['SCHOOL', 'PUBLIC']) {
      await page.getByLabel('题库范围').selectOption(s);
      await page
        .locator('.question-choice')
        .filter({ hasText: s + tag })
        .getByRole('checkbox')
        .check();
    }
    await expect(page.getByText(/已选 2 题/)).toBeVisible();
    await shot(page, 'assignment-picker');
    await button(page, '保存作业草稿').click();
    await expect(page).toHaveURL(/\/teacher\/assignments\/[\w-]+$/);
    await expect(page.getByText('2 道题', { exact: true })).toBeVisible();
  } finally {
    await other.close();
    await prisma.user.update({ where: { id: peer.id }, data: { active: false } });
  }
});

test('手动选择题即时分类、SVG、AI 讲解、终审及学生草稿与教师发布', async ({ page, browser }) => {
  const tag = Date.now(),
    title = '辨认水平投影 ' + tag;
  await author(page, title, '选择题');
  await page.getByLabel('选择方式').selectOption('MULTIPLE');
  for (const [i, k] of [...'ABCD'].entries())
    await page
      .getByLabel('选项 ' + k, { exact: true })
      .fill(['俯视图', '主视图', '仰视图', '左视图'][i]);
  await page.getByLabel('标准答案 A', { exact: true }).check();
  await page.getByLabel('标准答案 C', { exact: true }).check();
  await button(page, '＋ 新增章节').click();
  await page.getByLabel('新章节名称').fill('基本视图 ' + tag);
  await button(page, '创建并选中').click();
  await expect(page.getByRole('combobox', { name: '章节', exact: true })).toHaveValue(
    '基本视图 ' + tag,
  );
  await button(page, '＋ 新增知识点').click();
  await page.getByLabel('新知识点名称').fill('水平投影方向 ' + tag);
  await button(page, '创建并选中').click();
  await expect(page.getByRole('checkbox', { name: '水平投影方向 ' + tag })).toBeChecked();
  await page.getByLabel('上传题目配图', { exact: true }).setInputFiles(sample);
  await button(page, 'AI 转为 SVG 矢量图').click();
  await expect(page.getByAltText('题目矢量插图')).toBeVisible();
  await button(page, 'AI 生成题目讲解').click();
  await expect(page.getByLabel('讲解摘要')).toHaveValue('按投影方向判断视图。');
  await page.getByLabel('讲解摘要').fill('从上下两个方向观察水平投影。');
  await next(page);
  expect(await prisma.questionVersion.count({ where: { title } })).toBe(0);
  await expect(page.getByText('从上下两个方向观察水平投影。')).toBeVisible();
  await shot(page, 'choice-review');
  await button(page, '返回修改').click();
  await expect(page.getByLabel('标准答案 C', { exact: true })).toBeChecked();
  await next(page);
  const id = await confirmQuestion(page),
    path = await assign(page, id);
  const student = await browser.newPage();
  try {
    await login(student, 'student');
    await student.goto(path);
    await expect(student.getByAltText('题目矢量插图')).toBeVisible();
    await student.getByRole('checkbox', { name: 'A 俯视图' }).check();
    await draft(student);
    await expect(student.getByRole('checkbox', { name: 'A 俯视图' })).toBeChecked();
    await student.getByRole('checkbox', { name: 'C 仰视图' }).check();
    await shot(student, 'choice-answer');
    await submit(student);
    const result = student.url();
    await expect(student.getByText('学生作答', { exact: true }).first()).toBeVisible();
    await expect(student.getByText('标准答案', { exact: true })).toHaveCount(0);
    await expect(student.getByText('从上下两个方向观察水平投影。')).toHaveCount(0);
    await page.goto('/teacher/reviews/' + result.split('/').at(-1));
    await expect(page.getByRole('heading', { name: '自动比对建议' })).toBeVisible();
    await button(page, '保存教师确认结果').click();
    await button(page, '发布正式成绩').click();
    await page.getByRole('dialog').getByRole('button', { name: '确认继续' }).click();
    await expect(page.getByText(/已发布/, { exact: false }).first()).toBeVisible();
    await student.reload();
    await expect(student.getByRole('heading', { name: '教师正式成绩' })).toBeVisible();
    await expect(student.getByText('标准答案', { exact: true })).toBeVisible();
    await expect(
      student.getByText('从上下两个方向观察水平投影。', { exact: true }).first(),
    ).toBeVisible();
    await shot(student, 'released-result');
  } finally {
    await student.close();
  }
});

test('多空填空题保留等价答案，学生逐空恢复草稿并提交', async ({ page, browser }) => {
  await author(page, '两面投影的读法 ' + Date.now(), '填空题');
  await button(page, '＋ 添加空位').click();
  const standard = page.getByLabel('标准答案', { exact: true }),
    equivalent = page.getByLabel('等价答案（每行一个）');
  await standard.nth(0).fill('水平面');
  await equivalent.nth(0).fill('H\n水平投影面');
  await standard.nth(1).fill('正立面');
  await equivalent.nth(1).fill('V');
  await next(page);
  await expect(page.getByText(/水平面 \/ H \/ 水平投影面/)).toBeVisible();
  const id = await confirmQuestion(page),
    path = await assign(page, id, false);
  const student = await browser.newPage();
  try {
    await login(student, 'student');
    await student.goto(path);
    await student.getByLabel('第 1 空', { exact: true }).fill('H');
    await draft(student);
    await expect(student.getByLabel('第 1 空', { exact: true })).toHaveValue('H');
    await student.getByLabel('第 2 空', { exact: true }).fill('V');
    await shot(student, 'fill-answer');
    await submit(student);
    await expect(student.getByText('正立面', { exact: false })).toHaveCount(0);
    await page.goto('/teacher/reviews/' + student.url().split('/').at(-1));
    await expect(page.getByText('第 2 空 · 正确 · 符合标准答案')).toBeVisible();
    await shot(page, 'fill-comparison');
  } finally {
    await student.close();
  }
});

test('手动作图的接续与独立模式、动画终审、学生独立正等轴测作答', async ({ page, browser }) => {
  await author(page, '按三视图画正等轴测图 ' + Date.now(), '作图题');
  await draw(page, '实线');
  await page.getByRole('radio', { name: /否（使用独立/ }).check();
  await expect(page.getByLabel('学生独立编辑器')).toHaveValue('ISOMETRIC');
  await page.getByRole('radio', { name: /是（在原题/ }).check();
  await button(page, '标准答案图形').click();
  await expect(page.locator('[data-kind=segment][data-style=PROBLEM_VISIBLE]')).toHaveCount(1);
  await page.getByRole('radio', { name: /否（使用独立/ }).check();
  await expect(page.getByLabel('学生独立编辑器')).toHaveValue('ISOMETRIC');
  await draw(page, '实线');
  await button(page, 'AI 生成答案作图步骤讲解').click();
  await expect(page.getByLabel('讲解摘要')).not.toHaveValue('');
  await next(page);
  const preview = page.getByRole('region', { name: '立体图三维预览' });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/正交|视图|投影/);
  await page.getByText('微调动画步骤讲解', { exact: true }).click();
  await page.locator('.qb-cad details textarea').first().fill('先确定轴测轴，再画轮廓。');
  await shot(page, 'drawing-review');
  const id = await confirmQuestion(page),
    path = await assign(page, id);
  const student = await browser.newPage();
  try {
    await login(student, 'student');
    await student.setViewportSize({ width: 1440, height: 960 });
    await student.goto(path);
    await expect(student.locator('.geo-active svg [data-kind=segment]')).toHaveCount(0);
    await expect(student.getByText('题目参考图纸', { exact: true }).first()).toBeVisible();
    await draw(student, '虚线');
    await draft(student);
    await expect(student.locator('.geo-active svg [data-kind=segment]')).toHaveCount(1);
    await shot(student, 'independent-answer');
    await submit(student, '正式提交并排队批改');
    const attempt = await prisma.submissionAttempt.findUniqueOrThrow({
      where: { id: student.url().split('/').at(-1)! },
    });
    expect(attempt.geometryAnswer).toMatchObject({ editorType: 'ISOMETRIC' });
  } finally {
    await student.close();
  }
});

test('拍照录入两种分支、单步重试、实际五模型调用与三维播放', async ({ page, browser }) => {
  await login(page, 'teacher');
  const offset = models.calls.length;
  for (const drawing of [false, true]) {
    models.state.drawing = drawing;
    models.state.failSvg = !drawing;
    await page.goto('/teacher/questions/new');
    await button(page, '拍照 AI 录入').click();
    await page.getByLabel('题目图片（必填）', { exact: true }).setInputFiles(sample);
    await page.getByLabel('答案图片（推荐）', { exact: true }).setInputFiles(sample);
    await expect(page.locator('.uploaded')).toHaveCount(2);
    if (!drawing) await shot(page, 'photo-upload');
    await button(page, '开始 AI 智能解析生成').click();
    if (!drawing) {
      await expect(button(page, '重试该步骤')).toBeEnabled();
      await expect(page.locator('.qb-progress li').nth(0)).toHaveAttribute('data-state', '完成');
      await expect(page.locator('.qb-progress li').nth(1)).toContainText('未通过题库校验');
      await shot(page, 'photo-retry');
      await button(page, '直接进入手动编辑补充').click();
      await expect(page.getByLabel('题目名称')).toHaveValue('从图中识别俯视方向');
      await expect(page.getByLabel('标准答案 B', { exact: true })).toBeChecked();
      await button(page, '拍照 AI 录入').click();
      await button(page, '重试该步骤').click();
    }
    await expect(page.getByRole('heading', { name: '教师终审确认' })).toBeVisible();
    await page.getByText('查看 AI 录入记录', { exact: true }).click();
    await expect(page.locator('.qb-progress li[data-state="完成"]')).toHaveCount(4);
    await expect(page.locator('.qb-progress')).toContainText(
      actualModel(drawing ? 'question.extract_geometry' : 'question.image_to_svg'),
    );
    await shot(page, drawing ? 'photo-drawing-pipeline' : 'photo-objective-pipeline');
    if (drawing) {
      const preview = page.getByRole('region', { name: '立体图三维预览' });
      await expect(preview.locator('canvas')).toBeVisible();
      await preview.getByRole('button', { name: '俯视', exact: true }).click();
      await preview.getByRole('button', { name: '轴测', exact: true }).click();
      const timeline = page.getByRole('navigation', { name: '作图步骤时间轴' });
      await timeline.getByRole('button').last().click();
      await preview.scrollIntoViewIfNeeded();
      await shot(page, 'solid-animation');
    }
    await confirmQuestion(page);
  }
  expect(
    models.calls.slice(offset).filter((x) => x === actualModel('question.analyze')),
  ).toHaveLength(2);
  const admin = await browser.newPage();
  try {
    await login(admin, 'admin');
    await admin.goto('/admin/questions?scope=platform');
    await expect(library(admin, '共有题库')).toBeVisible();
    await expect(library(admin, '学校题库')).toHaveCount(0);
    await admin.goto('/admin/questions?schoolId=school-demo');
    await expect(library(admin, '学校题库')).toBeVisible();
    for (const [i, key] of tasks.entries()) {
      expect(models.calls.slice(offset)).toContain(actualModel(key));
      const result = await (
        await admin.request.get('/api/ai?view=invocations&taskKey=' + key)
      ).json();
      expect(result.items).toContainEqual(
        expect.objectContaining({
          status: 'SUCCEEDED',
          taskKey: key,
          snapshot: expect.objectContaining({ modelId: modelIds[i], model: actualModel(key) }),
        }),
      );
    }
  } finally {
    await admin.close();
  }
});
