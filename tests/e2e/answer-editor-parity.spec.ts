import { test, expect, type Page } from '@playwright/test';
import { GeometryDocument } from '@tuheng/contracts';
import { createDocument } from '@tuheng/geometry-core';
import { drawingPair, completeLineProjections, questionFields } from '../question-bank-fixture';
import { assign, confirmQuestion, login, shot } from './question-bank-v2-fixture';
import { loadSheet, readSheet } from './answer-sheet';
import { draw } from './editor-controls';

test.use({ viewport: { width: 1440, height: 1000 } });
const answerTab = (p: Page) => p.getByRole('button', { name: /② 参考答案图形/ });
const stemTab = (p: Page) => p.getByRole('button', { name: /① 题目图形/ });
const status = (p: Page) => p.getByRole('region', { name: '参考答案格式审查' }).getByRole('status');
const reference = (p: Page) => p.getByRole('complementary', { name: '参考图纸预览' });
async function start(p: Page, title: string) {
  await login(p, 'teacher');
  await p.goto('/teacher/questions/new');
  await p.getByLabel('题目名称').fill(title);
  await p.getByLabel('题目要求').fill('按题图补全投影，保留给定的几何条件。');
}
async function drawingTools(p: Page) {
  return p
    .locator('.geometry-editor [data-command]:visible')
    .evaluateAll((nodes) =>
      nodes.map((e) => [e.getAttribute('data-command'), e.getAttribute('aria-label')]),
    );
}

for (const independent of [false, true]) {
  test(
    (independent ? '独立正等轴测' : '接续原题') + '的教师空图、工具和参考面板与真实学生作业一致',
    async ({ page, browser }) => {
      const title =
        (independent ? '轴测轮廓练习' : '空间直线的三面投影') +
        ' · ' +
        String(Date.now()).slice(-5);
      await start(page, title);
      const stem = drawingPair().geometryDocument;
      const end = stem.entities.filter((e) => e.kind === 'point')[1];
      end.position = { x: 35, y: 26 };
      await loadSheet(page, stem);
      await answerTab(page).click();
      expect(await readSheet(page)).toEqual(GeometryDocument.parse(stem));
      await stemTab(page).click();
      const revised = structuredClone(stem);
      revised.settings.grid = 8;
      revised.sheet.allowAuxiliaryViews = false;
      const point = revised.entities.find((e) => e.kind === 'point')!;
      point.position.x += 1;
      await loadSheet(page, revised);
      await answerTab(page).click();
      expect(await readSheet(page)).toEqual(GeometryDocument.parse(revised));

      await page.getByRole('radio', { name: /否（使用独立/ }).check();
      for (const type of ['ISOMETRIC', 'OBLIQUE_DIMETRIC', 'THREE_VIEW'] as const) {
        await page.getByLabel('学生独立编辑器').selectOption(type);
        expect(await readSheet(page)).toEqual(GeometryDocument.parse(createDocument(type)));
        await expect(
          reference(page).locator('[data-style="PROBLEM_VISIBLE"][data-kind="segment"]'),
        ).toHaveCount(1);
      }
      await page.getByRole('radio', { name: /是（在原题/ }).check();
      await expect(reference(page)).toHaveCount(0);
      if (independent) await page.getByRole('radio', { name: /否（使用独立/ }).check();
      let empty = await readSheet(page);
      const tools = await drawingTools(page);
      const tag = independent ? 'independent' : 'continue';
      await page.locator('.geometry-editor').scrollIntoViewIfNeeded();
      await shot(page, 'm23-' + tag + '-teacher');
      if (independent) {
        await draw(page, '实线');
        await expect(status(page)).toHaveText(/未通过 · \d+ 项错误/);
        await stemTab(page).click();
        await page.getByRole('button', { name: /^下一步：预览/ }).click();
        await expect(answerTab(page)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByRole('heading', { name: '教师终审确认' })).toHaveCount(0);
        const badge = page.getByRole('region', { name: '参考答案格式审查' });
        const error = badge.getByRole('listitem').filter({ hasText: '悬空端点' });
        await error.getByRole('button').click();
        await expect(page.locator('[data-audit-markers]')).toBeVisible();
        await expect(
          page.getByRole('complementary', { name: '格式审核面板' }).locator('[aria-pressed=true]'),
        ).toContainText('悬空端点');
        await badge.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await shot(page, 'm23-audit-failed');
        // Replace the one open edge with a closed contour using the actual drafting tools.
        await page.getByLabel('学生独立编辑器').selectOption('OBLIQUE_DIMETRIC');
        await page
          .getByRole('dialog', { name: '确认操作' })
          .getByRole('button', { name: '确认继续' })
          .click();
        expect(await readSheet(page)).toEqual(
          GeometryDocument.parse(createDocument('OBLIQUE_DIMETRIC')),
        );
        await page.getByLabel('学生独立编辑器').selectOption('ISOMETRIC');
        await page.locator('[data-command=rectangle]:visible').click();
        const canvas = page.locator('.geo-active > svg');
        await canvas.click({ position: { x: 130, y: 140 } });
        await canvas.click({ position: { x: 220, y: 204 } });
      } else {
        const answer = completeLineProjections(revised);
        await loadSheet(page, answer);
        await stemTab(page).click();
        revised.metadata.title = '最新版题图';
        await loadSheet(page, revised);
        await answerTab(page).click();
        const merged = await readSheet(page);
        expect(merged.entities).toEqual(answer.entities);
        expect(merged.metadata.title).toBe(revised.metadata.title);
        await loadSheet(page, revised);
        empty = await readSheet(page);
        await loadSheet(page, merged);
      }
      await expect(status(page)).toHaveText('通过');
      await page.getByRole('button', { name: /^下一步：预览/ }).click();
      await expect(page.getByRole('heading', { name: '教师终审确认' })).toBeVisible();
      await expect(status(page)).toHaveText('通过');
      if (independent) {
        await page
          .getByRole('heading', { name: '答案图形 · 3D 与分步作图' })
          .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await shot(page, 'm23-audit-passed');
      }
      const id = await confirmQuestion(page);
      const assignment = await assign(page, id);
      const student = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      try {
        await login(student, 'student');
        await student.goto(assignment);
        expect(await readSheet(student)).toEqual(empty);
        expect(await drawingTools(student)).toEqual(tools);
        await expect(reference(student)).toHaveCount(independent ? 1 : 0);
        await student.locator('.geometry-editor').scrollIntoViewIfNeeded();
        await shot(student, 'm23-' + tag + '-student');
      } finally {
        await student.close();
      }
    },
  );
}

test('登录后的直接 HTTP 提交返回 422 和中文原因，修正后返回正式版本', async ({ page }) => {
  await login(page, 'teacher');
  const pair = drawingPair(true);
  const question = questionFields({ ...pair, title: 'HTTP 审核 ' + Date.now() });
  const post = (answerGeometryDocument: GeometryDocument) =>
    page.request.post('/api/actions/question', {
      headers: { Origin: new URL(page.url()).origin, 'x-tuheng-realm': 'STAFF' },
      data: { question: { ...question, answerGeometryDocument } },
    });
  const bad = drawingPair().geometryDocument;
  const invalid = {
    ...pair.answerGeometryDocument,
    entities: bad.entities.map((e) => ({
      ...e,
      layerId: 'answer',
      lineStyle: 'ANSWER_VISIBLE' as const,
    })),
  };
  const rejected = await post(invalid);
  expect(rejected.status()).toBe(422);
  expect(await rejected.json()).toMatchObject({
    error: 'ANSWER_GEOMETRY_AUDIT_FAILED',
    details: expect.arrayContaining([expect.stringContaining('悬空端点')]),
  });
  const fixed = await post(pair.answerGeometryDocument);
  expect(fixed.status()).toBe(200);
  expect((await fixed.json()).data).toMatchObject({ confirmed: true, version: 1 });
});
