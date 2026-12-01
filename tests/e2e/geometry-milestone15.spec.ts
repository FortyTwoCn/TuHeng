import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createDocument, loadGeometryDocument, localToSheet, point } from '@tuheng/geometry-core';
import { prepareLogin } from './identity-login';
import { choose } from './editor-controls';
import { at } from './editor-fixture';
import { captureCadReconstruction } from './cad-reconstruction-evidence';

test.use({ viewport: { width: 1440, height: 900 } });
const view = 'view-0';
const evidence = process.env.CAD_M15_EVIDENCE;

async function openDrawing(page: Page) {
  const email = await prepareLogin(page, 'student', '/geometry');
  await email.fill('student@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await choose(page, '登录');
  const editor = page.locator('.geometry-editor');
  await expect(editor).toHaveAttribute('data-workspace-ready', 'true');
  return { editor, canvas: editor.getByLabel('统一展开图绘图区') };
}

async function moveTo(page: Page, canvas: Locator, x: number, y: number) {
  const p = await at(canvas, x, y);
  await page.mouse.move(p.x, p.y);
  return p;
}

async function clickAt(page: Page, canvas: Locator, x: number, y: number) {
  const p = await at(canvas, x, y);
  await page.mouse.click(p.x, p.y);
}

async function snapshot(page: Page) {
  const download = page.waitForEvent('download');
  await choose(page, '导出 JSON');
  return loadGeometryDocument(readFileSync((await (await download).path())!, 'utf8'));
}

for (const axis of ['horizontal', 'vertical'] as const) {
  test(`grid and tracking quantize ${axis} line picks to consecutive intersections`, async ({
    page,
  }) => {
    const { editor, canvas } = await openDrawing(page);
    for (const name of ['网格捕捉', '对象捕捉追踪']) {
      const toggle = editor.getByRole('button', { name, exact: true });
      if ((await toggle.getAttribute('aria-pressed')) === 'false') await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    const spacing = editor.getByLabel('网格间距（mm）', { exact: true });
    await spacing.fill('10');
    await spacing.press('Enter');
    await choose(page, '直线');
    await clickAt(page, canvas, -20, 20);
    const slot = (t: number) => (axis === 'horizontal' ? { x: -t, y: 20.2 } : { x: -20.2, y: t });
    const marker = canvas.locator('[data-transient="snap-target"]');
    const feedback = editor.locator('[data-snap-feedback="true"]');
    for (const [raw, expected] of [
      [34.6, 30],
      [35.4, 40],
    ]) {
      const p = slot(raw);
      const cursor = await moveTo(page, canvas, p.x, p.y);
      await expect(marker).toHaveAttribute('data-snap-kind', 'GRID');
      const target = axis === 'horizontal' ? { x: -expected, y: 20 } : { x: -20, y: expected };
      await expect(marker).toHaveAttribute(
        'transform',
        new RegExp(`^translate\\(${target.x} ${-target.y}\\)`),
      );
      await expect(feedback).toContainText(
        axis === 'horizontal' ? '网格 · 水平追踪' : '网格 · 垂直追踪',
      );
      await expect(feedback).toHaveCSS('pointer-events', 'none');
      await expect
        .poll(async () => Math.abs((await feedback.boundingBox())!.y - cursor.y))
        .toBeLessThan(30);
    }
    if (evidence) await captureCadReconstruction(page, '15-grid-' + axis, evidence);
    const last = slot(35.4);
    await clickAt(page, canvas, last.x, last.y);
    await choose(page, '完成');
    const doc = await snapshot(page);
    const line = doc.entities.find((e) => e.kind === 'segment');
    if (!line) throw Error('Missing segment');
    expect(point(doc, line.startPoint)).toEqual({ x: 20, y: 20 });
    expect(point(doc, line.endPoint)).toEqual(
      axis === 'horizontal' ? { x: 40, y: 20 } : { x: 20, y: 40 },
    );
  });
}

test('standalone toolbar and inspector share the three roles and five CAD presets', async ({
  page,
}) => {
  const { editor, canvas } = await openDrawing(page);
  const toolbar = editor.getByRole('group', { name: '新图形的默认样式' });
  const roleNames = ['题目线', '作答线', 'AI 纠错线'];
  const patternNames = ['粗实线', '细实线', '虚线', '点画线', '双点画线'];
  await expect(toolbar.getByLabel('业务线').locator('option')).toHaveText(roleNames);
  await expect(toolbar.getByLabel('绘图线型').locator('option')).toHaveText(patternNames);
  await expect(toolbar.getByLabel('业务线')).toHaveValue('ANSWER');
  await toolbar.getByLabel('业务线').selectOption('PROBLEM');
  await toolbar.getByLabel('绘图线型').selectOption('THIN_SOLID');
  await choose(page, '直线');
  await clickAt(page, canvas, -48, 32);
  await clickAt(page, canvas, -18, 32);
  await choose(page, '完成');
  await clickAt(page, canvas, -34, 32);
  await choose(page, '编辑属性');
  const inspector = editor.getByRole('dialog', { name: '对象属性' });
  await expect(inspector.getByLabel('业务线').locator('option')).toHaveText(roleNames);
  await expect(inspector.getByLabel('通用线型').locator('option')).toHaveText(patternNames);
  await expect(inspector.getByLabel('业务线')).toHaveValue('PROBLEM');
  await expect(inspector.getByLabel('通用线型')).toHaveValue('THIN_SOLID');
  await inspector.getByLabel('业务线').selectOption('AI_CORRECTION');
  await inspector.getByLabel('通用线型').selectOption('PHANTOM');
  const line = canvas.locator('[data-kind="segment"]');
  await expect(line).toHaveAttribute('data-style', 'AI_CORRECTION');
  await expect(line).toHaveAttribute('stroke', 'var(--cad-correction)');
  if (evidence) await captureCadReconstruction(page, '15-business-line-inspector', evidence);
  const doc = await snapshot(page);
  expect(doc.entities.find((e) => e.kind === 'segment')).toMatchObject({
    lineStyle: 'AI_CORRECTION',
    appearance: { pattern: 'PHANTOM', widthMm: 0.25 },
  });
  await expect(editor.getByRole('button', { name: '无限辅助线', exact: true })).toHaveCount(0);
  await expect(editor.locator('[data-command="line"]')).toHaveCount(0);
});

test('a saved infinite guide renders as a read-only reference and can still provide a snap', async ({
  page,
}) => {
  const { editor, canvas } = await openDrawing(page);
  const doc = createDocument('VHW_PROJECTION');
  doc.layers = [
    { id: 'stem', role: 'PROBLEM_STEM' },
    { id: 'answer', role: 'STUDENT_ANSWER' },
    { id: 'construction', role: 'CONSTRUCTION' },
  ];
  doc.entities.push({
    id: 'legacy-guide',
    kind: 'line',
    layerId: 'construction',
    lineStyle: 'CONSTRUCTION',
    viewId: view,
    scope: 'SHEET',
    anchor: { x: 16, y: 34 },
    direction: { x: 1, y: 0 },
    referenceEntityId: null,
  });
  const input = editor.getByLabel('加载几何 JSON');
  await input.setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  const shape = canvas.locator('[data-kind="line"][data-style="CONSTRUCTION"]');
  await expect(shape.locator('line')).toHaveCount(1);
  await expect(shape).toHaveAttribute('stroke', 'var(--cad-axis)');
  const anchor = localToSheet(doc, view, { x: 22, y: 34 });
  await clickAt(page, canvas, anchor.x, anchor.y);
  const inspector = editor.getByRole('dialog', { name: '对象属性' });
  await expect(inspector).toContainText('旧辅助线');
  await expect(inspector).toContainText('只读');
  await expect(inspector.getByRole('button', { name: '复制', exact: true })).toBeDisabled();
  await expect(inspector.getByRole('button', { name: '删除', exact: true })).toBeDisabled();
  if (evidence) await captureCadReconstruction(page, '15-legacy-line-readonly', evidence);
  await choose(page, '关闭对象属性');
  await choose(page, '点');
  await moveTo(page, canvas, anchor.x, anchor.y + 0.2);
  await expect(editor.locator('[data-snap-feedback="true"]')).toContainText(/就近点|线上点|垂足/);
  await clickAt(page, canvas, anchor.x, anchor.y + 0.2);
  await page.keyboard.press('Escape');
  const after = await snapshot(page);
  expect(after.entities[0]).toEqual(doc.entities[0]);
  expect(after.entities.at(-1)).toMatchObject({ kind: 'point', position: { y: 34 } });
});
