import { test, expect, type Page } from '@playwright/test';
import { prisma } from '@tuheng/database';
import { nextLoginId } from '../../packages/infrastructure/src/organization-provisioning';
import { questionFields, choice } from '../question-bank-fixture';
import { draw } from './editor-controls';
import { loadSheet, readSheet } from './answer-sheet';
import { readFile } from 'node:fs/promises';
import { createDocument } from '@tuheng/geometry-core';
import { boxDrawing, outline } from '../drawing-projection-fixtures';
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
async function showReferenceSolid(p: Page) {
  const ref = p.locator('.qb-reference-preview');
  await expect(ref).toBeVisible();
  const tab = ref.getByRole('button', { name: '立体', exact: true });
  if (await tab.isVisible()) await tab.click();
  await expect(ref.locator('canvas')).toBeVisible();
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
  await button(page, '删除选项 B').click();
  await expect(page.getByLabel('选项 B', { exact: true })).toHaveValue('仰视图');
  await expect(page.getByLabel('标准答案 B', { exact: true })).toBeChecked();
  await expect(page.getByLabel('选项 D', { exact: true })).toHaveCount(0);
  await button(page, '＋ 添加选项').click();
  await page.getByLabel('选项 D', { exact: true }).fill('主视图');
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
  await page.locator('#qb-figure').getByRole('button', { name: '一键 AI 转为 SVG 矢量图' }).click();
  await expect(page.getByAltText('题目矢量插图')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /仅以 SVG/ })).toBeChecked();
  await button(page, 'AI 生成题目讲解').click();
  await expect(page.getByLabel('讲解摘要')).toHaveValue('按投影方向判断视图。');
  await page.getByLabel('讲解摘要').fill('从上下两个方向观察水平投影。');
  await next(page);
  expect(await prisma.questionVersion.count({ where: { title } })).toBe(0);
  await expect(page.locator('.qb-explanation p')).toHaveText('从上下两个方向观察水平投影。');
  await expect(page.getByRole('link', { name: /题干附件/ })).toHaveCount(0);
  await page.getByText('微调标题与题干', { exact: true }).click();
  await page.getByLabel('题目要求').fill('根据图中投影方向，选出两个正确视图。');
  await page.getByText('微调标题与题干', { exact: true }).click();
  await page.getByText('微调讲解摘要与步骤', { exact: true }).click();
  await page.getByLabel('解析步骤（每行一项）').fill('找到投影方向\n核对可见轮廓');
  await page.getByText('微调讲解摘要与步骤', { exact: true }).click();
  await shot(page, 'choice-review');
  await button(page, '返回修改').click();
  await expect(page.getByLabel('标准答案 B', { exact: true })).toBeChecked();
  await expect(page.locator('#qb-figure .uploaded')).toHaveCount(1);
  await next(page);
  const id = await confirmQuestion(page),
    path = await assign(page, id);
  const student = await browser.newPage();
  try {
    await login(student, 'student');
    await student.goto(path);
    await expect(student.getByAltText('题目矢量插图')).toBeVisible();
    expect((await prisma.questionVersion.findUniqueOrThrow({ where: { id } })).assetIds).toEqual(
      [],
    );
    await page.goto('/teacher/questions/' + id);
    await expect(page.locator('#qb-figure .uploaded')).toHaveCount(1);
    await expect(button(page, '重新生成 SVG')).toBeEnabled();
    const sourceHref = await page.locator('#qb-figure .uploaded img').getAttribute('src');
    expect((await student.request.get(sourceHref!.replace('STAFF', 'STUDENT'))).status()).toBe(403);
    await student.getByRole('checkbox', { name: 'A 俯视图' }).check();
    await draft(student);
    await expect(student.getByRole('checkbox', { name: 'A 俯视图' })).toBeChecked();
    await student.getByRole('checkbox', { name: 'B 仰视图' }).check();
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
  const standard = page.getByLabel(/第 \d+ 空 · 标准答案/),
    equivalent = page.getByLabel('等价答案（每行一个）');
  await standard.nth(0).fill('水平面');
  await page.getByText('高级比对选项', { exact: true }).first().click();
  await equivalent.nth(0).fill('H\n水平投影面');
  await standard.nth(1).fill('正立面');
  await page.getByText('高级比对选项', { exact: true }).last().click();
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
  const problem = boxDrawing();
  problem.entities.forEach((e) => {
    e.layerId = problem.layers.find((l) => l.role === 'PROBLEM')!.id;
    e.lineStyle = 'PROBLEM_VISIBLE';
  });
  await page.getByLabel('加载几何 JSON').setInputFiles({
    name: '题干三视图.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(problem)),
  });
  await expect(page.getByRole('button', { name: /① 题目图形/ })).toContainText('已绘 24 项');
  await page.getByRole('radio', { name: /否（使用独立/ }).check();
  await expect(page.getByLabel('学生独立编辑器')).toHaveValue('ISOMETRIC');
  await page.getByRole('radio', { name: /是（在原题/ }).check();
  await page.getByRole('button', { name: /② 参考答案图形/ }).click();
  await expect(
    page.locator('.geo-active [data-kind=segment][data-style=PROBLEM_VISIBLE]'),
  ).toHaveCount(12);
  await page.getByRole('radio', { name: /否（使用独立/ }).check();
  await expect(page.getByLabel('学生独立编辑器')).toHaveValue('ISOMETRIC');
  await draw(page, '实线');
  const iso = createDocument('ISOMETRIC');
  outline(iso, 0, 'top', [
    [-26, 12],
    [0, 25],
    [25, 12],
    [0, -1],
  ]);
  outline(
    iso,
    0,
    'left',
    [
      [-26, 12],
      [-26, -10],
      [0, -23],
      [0, -1],
    ],
    false,
  );
  outline(
    iso,
    0,
    'right',
    [
      [0, -23],
      [25, -10],
      [25, 12],
    ],
    false,
  );
  await page.getByLabel('加载几何 JSON').setInputFiles({
    name: '轴测参考答案.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(iso)),
  });
  await expect(page.getByRole('button', { name: /② 参考答案图形/ })).toContainText(
    '已绘 ' + iso.entities.length + ' 项',
  );
  await button(page, 'AI 生成答案作图步骤讲解').click();
  await expect(page.getByLabel('讲解摘要')).not.toHaveValue('');
  await next(page);
  const preview = page.getByRole('region', { name: '立体图三维预览' });
  await expect(preview).toBeVisible();
  await expect(page.getByText('由题目正交视图生成的 3D 立体参考')).toBeVisible();
  await expect(preview.locator('canvas')).toBeVisible();
  await expect(page.getByText('三维重建需要至少两张正交投影视图。')).toHaveCount(0);
  const legend = page.locator('.geo-construction-legend');
  expect(await legend.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.getByText('微调动画步骤讲解', { exact: true }).click();
  await page.locator('.qb-cad details textarea').first().fill('先确定轴测轴，再画轮廓。');
  await page.getByText('微调动画步骤讲解', { exact: true }).click();
  await page.getByRole('navigation', { name: '作图步骤时间轴' }).getByRole('button').last().click();
  await page
    .locator('.qb-reference-preview')
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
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
    await expect(student.locator('.qb-reference-preview')).toHaveCount(0);
    await page.goto('/teacher/reviews/' + attempt.id);
    await showReferenceSolid(page);
    await page.getByLabel('投影关系与作图正确性得分').fill('8');
    await page.getByLabel('图线表达与作图规范得分').fill('2');
    for (const input of await page.getByLabel('判分证据与错误说明').all())
      await input.fill('已逐项核对参考图形。');
    await page.getByLabel('给学生的指导').fill('请复看参考图形的绘制顺序。');
    await button(page, '保存教师确认结果').click();
    await button(page, '发布正式成绩').click();
    await page.getByRole('dialog').getByRole('button', { name: '确认继续' }).click();
    await expect(page.getByText('正式成绩已发布', { exact: true })).toBeVisible();
    await student.reload();
    await showReferenceSolid(student);
    await student.locator('.qb-reference-preview').scrollIntoViewIfNeeded();
    await shot(student, 'drawing-released');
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
    const fileInput = page.getByLabel('题目图片（必填）', { exact: true });
    for (const input of await page.locator('.upload-zone input[type=file]').all()) {
      await expect(input).toBeHidden();
      expect(await input.boundingBox()).toBeNull();
    }
    if (drawing) await fileInput.setInputFiles(sample);
    else {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.evaluate(
        async (base64) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) }),
          ]);
        },
        (await readFile(sample)).toString('base64'),
      );
      await page.getByRole('group', { name: '题目图片（必填）粘贴区域' }).click();
      await page.keyboard.press('Control+v');
      await expect(page.locator('.uploaded')).toHaveCount(1);
    }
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

test('拍照分步核对、单步重跑、创建推荐分类和模糊答案补全', async ({ page }) => {
  await login(page, 'teacher');
  const chapter = '辅助投影 ' + Date.now();
  Object.assign(models.state, { drawing: false, missing: 'choice', chapter, failSvg: false });
  try {
    await page.goto('/teacher/questions/new');
    await button(page, '拍照 AI 录入').click();
    await expect(page.locator('.qb-model-status [data-ready="true"]')).toHaveCount(5);
    await page.getByLabel('题目图片（必填）', { exact: true }).setInputFiles(sample);
    const before = models.calls.length;
    await button(page, '识别后先核对再建图').click();
    await button(page, '开始 AI 智能解析生成').click();
    await expect(page.getByLabel('识别题型')).toHaveValue('CHOICE');
    expect(models.calls.slice(before)).toEqual([actualModel('question.analyze')]);
    await page.getByLabel('识别题型').selectOption('DRAWING');
    await page.getByLabel('题图编辑器').selectOption('VH_PROJECTION');
    await page.getByLabel('在原题图形上接着作图').uncheck();
    await expect(page.getByLabel('独立作答编辑器')).toHaveValue('ISOMETRIC');
    await shot(page, 'photo-confirm-mode');
    const step = page.locator('.qb-progress li');
    await step.nth(0).getByRole('button', { name: '重跑此步' }).click();
    await expect(page.getByLabel('识别题型')).toHaveValue('CHOICE');
    expect(models.calls.slice(before)).toEqual(Array(2).fill(actualModel('question.analyze')));
    await button(page, '继续后续步骤').click();
    await expect(page.locator('#qb-objective.qb-invalid')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '请人工核对补全' })).toBeVisible();
    await page.getByText('查看 AI 录入记录', { exact: true }).click();
    await expect(step.nth(3)).toHaveAttribute('data-state', '待人工补全');
    expect(models.calls.slice(before)).not.toContain(actualModel('question.explain'));
    await shot(page, 'photo-missing-answer');
    await page.getByLabel('标准答案 B', { exact: true }).check();
    await expect(button(page, '一键创建推荐章节 “' + chapter + '”')).toBeVisible();
    await button(page, '投影方向').click();
    await expect(
      page
        .getByRole('group', { name: '当前章节' })
        .getByRole('checkbox', { name: '投影方向', exact: true }),
    ).toBeChecked();
    await expect(page.getByRole('button', { name: /一键创建推荐章节/ })).toHaveCount(0);
    await next(page);
    await page.getByText('查看 AI 录入记录', { exact: true }).evaluate((el) => {
      if (!(el.parentElement as HTMLDetailsElement).open) (el as HTMLElement).click();
    });
    const old = models.calls.length;
    await step.nth(1).getByRole('button', { name: '重跑此步' }).click();
    await expect(step.nth(1)).toHaveAttribute('data-state', '完成');
    await expect(step.nth(2)).toHaveAttribute('data-state', '等待');
    expect(models.calls.slice(old)).toEqual([actualModel('question.image_to_svg')]);
    Object.assign(models.state, { missing: 'fill', chapter: chapter + ' II' });
    await button(page, '一键全自动').click();
    await button(page, '重新识别全部').click();
    await expect(page.locator('#qb-objective.qb-invalid')).toContainText('第 1 空');
    await button(page, '一键创建推荐章节 “' + chapter + ' II”').click();
    await expect(page.getByRole('button', { name: /一键创建推荐章节/ })).toHaveCount(0);
    await page.getByRole('combobox', { name: '章节', exact: true }).selectOption('');
    await button(page, '＋ 新增知识点').click();
    await expect(page.getByText('请先选择或新增章节后再添加知识点')).toBeVisible();
    Object.assign(models.state, { missing: 'drawing', drawing: true });
    await button(page, '拍照 AI 录入').click();
    await button(page, '重新识别全部').click();
    await expect(page.locator('#qb-drawing-answer.qb-invalid')).toBeVisible();
    await expect(page.getByRole('button', { name: /② 参考答案图形/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    Object.assign(models.state, { missing: null, drawing: false, chapter: '视图与投影' });
  }
});

test('拍照重建的断口转入参考答案页定位，暂存续编后修正并正式入库', async ({ page }) => {
  await login(page, 'teacher');
  Object.assign(models.state, { drawing: true, invalidDrawing: 'open-contour', missing: null });
  try {
    await page.goto('/teacher/questions/new');
    await button(page, '拍照 AI 录入').click();
    await page.getByLabel('题目图片（必填）', { exact: true }).setInputFiles(sample);
    const start = models.calls.length;
    await button(page, '开始 AI 智能解析生成').click();
    const audit = page.getByRole('region', { name: '参考答案格式审查' });
    await expect(audit).toContainText('悬空端点');
    await expect(page.getByRole('button', { name: /② 参考答案图形/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('[data-audit-markers]')).toBeVisible();
    expect(models.calls.slice(start)).not.toContain(actualModel('question.animation'));
    const title = '拍照断口续编 ' + Date.now();
    await page.getByLabel('题目名称').fill(title);
    const extracted = await readSheet(page);
    await audit.scrollIntoViewIfNeeded();
    await shot(page, 'm23-photo-repair');
    await button(page, '暂存为待确认草稿').click();
    await page
      .locator('.qb-list-row')
      .filter({ hasText: title })
      .getByRole('link', { name: '继续编辑确认' })
      .click();
    await page.getByRole('button', { name: /② 参考答案图形/ }).click();
    expect(await readSheet(page)).toEqual(extracted);
    await expect(audit).toContainText('悬空端点');
    await loadSheet(page, boxDrawing());
    await expect(audit.getByRole('status')).toHaveText('通过');
    await next(page);
    await confirmQuestion(page);
  } finally {
    Object.assign(models.state, { drawing: false, invalidDrawing: null });
  }
});

test('拍照答案引用损坏时保留有效题图，定位到可直接落笔的独立作答图纸', async ({ page }) => {
  await login(page, 'teacher');
  Object.assign(models.state, { drawing: true, invalidDrawing: 'broken-reference' });
  try {
    await page.goto('/teacher/questions/new');
    await button(page, '拍照 AI 录入').click();
    await page.getByLabel('题目图片（必填）', { exact: true }).setInputFiles(sample);
    await button(page, '开始 AI 智能解析生成').click();
    await expect(page.locator('#qb-drawing-answer.qb-invalid')).toContainText('参考答案无法载入');
    await expect(page.getByRole('region', { name: '参考答案格式审查' })).toContainText(
      '缺少作答图元',
    );
    const reference = page.getByRole('complementary', { name: '参考图纸预览' });
    await expect(
      reference.locator('[data-style="PROBLEM_VISIBLE"][data-kind="segment"]'),
    ).toHaveCount(1);
    expect((await readSheet(page)).entities).toEqual([]);
  } finally {
    Object.assign(models.state, { drawing: false, invalidDrawing: null });
  }
});

test('未保存离开保护、会话恢复、学校草稿续编和连续录题', async ({ page, browser }) => {
  const title = '补绘轮廓 ' + Date.now();
  await author(page, title, '选择题');
  await page.getByRole('radio', { name: /学校题库/ }).check();
  await page.getByLabel('选项 A', { exact: true }).fill('俯视图');
  await page.getByRole('link', { name: '返回题库', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  const key = 'tuheng:question-draft:teacher:school-demo';
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toContain(title);
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await button(page, '恢复草稿').click();
  await expect(page.getByLabel('题目名称')).toHaveValue(title);
  await button(page, '暂存为待确认草稿').click();
  await expect(page).toHaveURL(/\/teacher\/questions\?bank=SCHOOL$/);
  const row = page.locator('.qb-list-row').filter({ hasText: title });
  await expect(row).toContainText('待确认');
  await shot(page, 'pending-draft');
  await row.getByRole('link', { name: '继续编辑确认' }).click();
  for (const k of 'BCD') await page.getByLabel('选项 ' + k, { exact: true }).fill('投影 ' + k);
  await page.getByLabel('标准答案 A', { exact: true }).check();
  await next(page);
  await expect(button(page, '提交并继续添加下一题')).toHaveCount(0);
  const originalId = await confirmQuestion(page);
  const admin = await browser.newPage();
  try {
    await login(admin, 'admin');
    await admin.goto('/admin/questions/' + originalId + '?schoolId=school-demo');
    const response = admin.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/api/actions/question'),
    );
    await button(admin, '暂存为待确认草稿').click();
    const saved = await response;
    expect(saved.status()).toBe(200);
    const copy = (await saved.json()).data;
    const original = await prisma.questionVersion.findUniqueOrThrow({ where: { id: originalId } });
    expect(copy.confirmed).toBe(false);
    expect(copy.questionId).not.toBe(original.questionId);
    expect(original.confirmed).toBe(true);
  } finally {
    await admin.close();
  }
  await page.goto('/teacher/questions/new');
  await button(page, '填空题').click();
  await page.getByLabel('题目名称').fill('连续录题 ' + title);
  await page.getByLabel('题目要求').fill('写出投影平面。');
  await page.getByLabel('第 1 空 · 标准答案').fill('水平面');
  await page.getByRole('radio', { name: /学校题库/ }).check();
  const chapter = await page.getByRole('combobox', { name: '章节', exact: true }).inputValue();
  await next(page);
  await button(page, '提交并继续添加下一题').click();
  await expect(page.getByRole('status').filter({ hasText: '已提交至题库' })).toBeVisible();
  await expect(page.getByLabel('题目名称')).toHaveValue('');
  await expect(page.getByLabel('第 1 空 · 标准答案')).toHaveValue('');
  await shot(page, 'continue-authoring');
  await expect(page.getByRole('radio', { name: /学校题库/ })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '章节', exact: true })).toHaveValue(chapter);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toBeNull();
  await page.getByRole('link', { name: '返回题库', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/questions\?bank=SCHOOL$/);
});
