import { expect, test, type Locator, type Page } from '@playwright/test';
import type { GeometryDocument } from '@tuheng/contracts';
import { createDocument, distance, point } from '@tuheng/geometry-core';
import { outline, projectedCircle } from '../drawing-projection-fixtures';
import { activateCommand, at, setup } from './editor-fixture';

const read = (page: Page) => page.evaluate(() => window.editorFixture.documents()[0]!);
const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });

async function open(page: Page, doc: GeometryDocument) {
  await setup(page);
  const editor = page.locator('[data-editor=a]');
  await editor.evaluate((element) => {
    element.style.width = '100%';
    (element.nextElementSibling as HTMLElement).hidden = true;
  });
  await editor.getByLabel('加载几何 JSON').setInputFiles({
    name: 'drawing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect.poll(() => read(page)).toEqual(doc);
  return editor;
}

async function clickDrawing(svg: Locator, x: number, y: number) {
  const p = await at(svg, x, y);
  await svg.page().mouse.click(p.x, p.y);
}

test.use({ viewport: { width: 1440, height: 900 } });

test('clicking a stepped region hatches around the circular hole and confirms with a Chinese status', async ({
  page,
}) => {
  const drawing = createDocument('VHW_PROJECTION');
  const outer = outline(drawing, 0, 'step', [
    [8, 6],
    [38, 6],
    [38, 18],
    [24, 18],
    [24, 28],
    [8, 28],
  ]);
  projectedCircle(drawing, 0, 'hole', [16, 14], 3);
  outline(
    drawing,
    0,
    'diameter',
    [
      [13, 14],
      [19, 14],
    ],
    false,
  );
  const editor = await open(page, drawing);
  await activateCommand(editor, 'hatch');
  const svg = editor.locator('.geo-active > svg');
  await clickDrawing(svg, -20, 22);
  await button(editor, '完成').click();
  await expect(editor.locator('.cad-step-message')).toHaveText('剖面线已完成');
  const hatch = (await read(page)).entities.find((entity) => entity.kind === 'hatch');
  expect(hatch?.loops.map((ring) => [...ring].sort())).toEqual([outer.sort(), ['hole']]);
  await expect(svg.locator('[data-kind=hatch] path')).toBeVisible();
});

test('moves through the HUD, types 60 and an angle, and backs up the line chain without leaving it', async ({
  page,
}) => {
  const editor = await open(page, createDocument('ISOMETRIC'));
  const svg = editor.locator('.geo-active > svg');
  await activateCommand(editor, 'segment');
  await clickDrawing(svg, -39, -11);
  await button(editor, '退一步').click();
  await expect(editor.getByLabel('动态长度')).toHaveCount(0);
  await expect(editor.locator('[data-command=segment]')).toHaveAttribute('aria-pressed', 'true');
  await clickDrawing(svg, -39, -11);
  const target = await at(svg, -12, 16);
  await page.mouse.move(target.x, target.y);
  const rubber = svg.locator('[data-transient=rubber-band]');
  await expect
    .poll(() => rubber.evaluate((el: SVGLineElement) => el.getTotalLength()))
    .toBeGreaterThan(10);
  const length = editor.getByLabel('动态长度');
  const oldValue = await length.inputValue();
  const field = (await length.boundingBox())!;
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
  await expect(length).not.toHaveValue(oldValue);

  await page.mouse.move(target.x, target.y);
  await expect(length).toHaveValue(oldValue);
  await page.keyboard.type('60');
  await expect(length).toBeFocused();
  await expect(length).toHaveValue('60');
  const fixed = await rubber.getAttribute('y2');
  const otherDirection = await at(svg, -25, -30);
  await page.mouse.move(otherDirection.x, otherDirection.y);
  await expect(rubber).toHaveAttribute('y2', fixed!);
  await page.keyboard.press('Enter');
  const first = await read(page);
  const firstLine = first.entities.find((entity) => entity.kind === 'segment')!;
  expect(
    distance(point(first, firstLine.startPoint), point(first, firstLine.endPoint)),
  ).toBeCloseTo(60, 9);
  expect(point(first, firstLine.endPoint).y).toBeGreaterThan(point(first, firstLine.startPoint).y);

  async function drawVertical() {
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    const angle = editor.getByLabel('动态角度');
    await expect(angle).toBeFocused();
    await angle.fill('90');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await read(page)).entities.filter((e) => e.kind === 'segment').length)
      .toBe(2);
  }
  await drawVertical();
  const saved = await read(page);
  await button(editor, '退一步').click();
  await expect.poll(() => read(page)).toEqual(first);
  await expect(svg).toBeFocused();
  await drawVertical();
  const redraw = await read(page);
  const second = redraw.entities.filter((e) => e.kind === 'segment')[1];
  expect(second.startPoint).toBe(firstLine.endPoint);
  expect(point(redraw, second.endPoint)).toEqual(
    point(saved, saved.entities.filter((e) => e.kind === 'segment')[1].endPoint),
  );
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(page)).toEqual(first);
  await expect(editor.locator('[data-command=segment]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+y');
  await expect.poll(() => read(page)).toEqual(redraw);
  await page.keyboard.type('8');
  await page.keyboard.press('Escape');
  await expect(length).toHaveCount(0);
  await expect(editor.locator('[data-command=segment]')).toHaveAttribute('aria-pressed', 'true');
});

test('CAD line presets keep layer ink and dimensions stack polished tolerances to the right', async ({
  page,
}) => {
  const editor = await open(page, createDocument('VHW_PROJECTION'));
  const svg = editor.locator('.geo-active > svg');
  const pattern = editor.getByLabel('绘图线型');
  const color = editor.getByLabel('绘图颜色');
  await pattern.selectOption('CENTER');
  await expect(color).toHaveValue('#e7f1f4');
  await pattern.selectOption('SOLID');
  await expect(color).toHaveValue('#e7f1f4');
  await color.fill('#f6f6f6');
  await pattern.selectOption('PHANTOM');
  await pattern.selectOption('SOLID');
  await expect(color).toHaveValue('#f6f6f6');
  await button(editor, '默认（随主题）').click();
  await button(editor, '切换浅色画布').click();
  await expect(color).toHaveValue('#253b47');
  await activateCommand(editor, 'segment');
  await clickDrawing(svg, -10, 16);
  await page.keyboard.type('60');
  await page.keyboard.press('Tab');
  await editor.getByLabel('动态角度').fill('0');
  await page.keyboard.press('Enter');
  await button(editor, '完成').click();
  expect((await read(page)).entities.find((e) => e.kind === 'segment')?.appearance).toEqual({
    pattern: 'SOLID',
    widthMm: 0.5,
  });
  await expect(svg.locator('[data-kind=segment]')).toHaveCSS('stroke', 'rgb(37, 59, 71)');

  await activateCommand(editor, 'linearDimension');
  await clickDrawing(svg, -10, 16);
  await clickDrawing(svg, -70, 16);
  await clickDrawing(svg, -38, 22);
  const label = svg.getByText('60.00 mm', { exact: true });
  await label.dblclick();
  const properties = editor.getByRole('dialog', { name: '对象属性' });
  await properties.getByText('尺寸公差', { exact: true }).click();
  await properties.getByLabel('公差代号', { exact: true }).fill('H7');
  await properties.getByLabel('上偏差', { exact: true }).fill('+0.05');
  await properties.getByLabel('下偏差', { exact: true }).fill('-0.02');
  await button(properties, '确认属性').click();
  await button(properties, '关闭对象属性').click();
  const group = svg.locator('[data-kind=dimension]');
  await expect(group).toHaveCSS('stroke-dasharray', 'none');
  expect((await read(page)).entities.find((e) => e.kind === 'dimension')?.appearance).toEqual({
    pattern: 'SOLID',
    widthMm: 0.25,
  });
  const rect = async (name: string) =>
    (await group.getByText(name, { exact: true }).boundingBox())!;
  const [nominal, code, upper, lower] = await Promise.all(
    ['60.00 mm', 'H7', '+0.05', '-0.02'].map(rect),
  );
  expect(code.x).toBeGreaterThan(nominal.x + nominal.width);
  expect(upper.x).toBeGreaterThan(code.x + code.width);
  expect(lower.x).toBeCloseTo(upper.x, 1);
  expect(lower.y).toBeGreaterThan(upper.y + upper.height / 2);
});

test('history jump restores keyboard focus, and Escape clears a selected object after a topbar change', async ({
  page,
}) => {
  const editor = await open(page, createDocument('ISOMETRIC'));
  const svg = editor.locator('.geo-active > svg');
  await activateCommand(editor, 'point');
  for (const x of [-29, -9, 11]) await clickDrawing(svg, x, 16);
  await page.keyboard.press('Escape');
  await button(editor, '撤销与恢复历史').click();
  await editor.getByRole('button', { name: /撤销 2 步/ }).click();
  await expect(svg).toBeFocused();
  await expect.poll(async () => (await read(page)).entities.length).toBe(1);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await read(page)).entities.length).toBe(2);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await read(page)).entities.length).toBe(3);
  const target = (await read(page)).entities.find((e) => e.kind === 'point')!;
  await clickDrawing(svg, target.position.x, target.position.y);
  await expect(editor.getByText('已选 1', { exact: true })).toBeVisible();
  const pattern = editor.getByLabel('绘图线型');
  await pattern.selectOption('CENTER');
  await expect(svg).toBeFocused();
  await pattern.focus();
  await page.keyboard.press('Escape');
  await expect(svg).toBeFocused();
  await expect(editor.getByText('已选 1', { exact: true })).toHaveCount(0);
});

test('types a circle radius, a negative rotation angle, and a compass opening from the canvas', async ({
  page,
}) => {
  const editor = await open(page, createDocument('ISOMETRIC'));
  const svg = editor.locator('.geo-active > svg');
  await activateCommand(editor, 'circle');
  await clickDrawing(svg, 18, 11);
  await page.keyboard.type('12.5');
  await expect(editor.getByLabel('动态半径')).toHaveValue('12.5');
  await page.keyboard.press('Enter');
  const before = await read(page);
  const circle = before.entities.find((e) => e.kind === 'circle')!;
  expect(circle.radius).toBe(12.5);
  const center = point(before, circle.center);
  await clickDrawing(svg, center.x + circle.radius, center.y);
  await activateCommand(editor, 'rotate');
  await clickDrawing(svg, 0, 0);
  await page.keyboard.type('-90');
  await expect(editor.getByLabel('动态旋转角')).toHaveValue('-90');
  await page.keyboard.press('Enter');
  const rotated = point(await read(page), circle.center);
  expect(rotated.x).toBeCloseTo(center.y, 0);
  expect(rotated.y).toBeCloseTo(-center.x, 0);

  await activateCommand(editor, 'compass');
  await clickDrawing(svg, -24, -10);
  await page.keyboard.type('7.5');
  await expect(editor.getByLabel('动态圆规开度')).toHaveValue('7.5');
  await page.keyboard.press('Enter');
  await expect(editor.locator('.cad-step-message')).toHaveText('选择落针中心');
  await clickDrawing(svg, -24, -10);
  const aim = await at(svg, -11, -10);
  await page.mouse.move(aim.x, aim.y);
  await page.mouse.click(aim.x, aim.y, { button: 'right' });
  expect((await read(page)).entities.find((e) => e.kind === 'arc')?.radius).toBe(7.5);
});

test('anchors the overlapping-object selector at the click and keeps object properties actionable on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const drawing = createDocument('ISOMETRIC');
  for (const id of ['ring-one', 'ring-two']) projectedCircle(drawing, 0, id, [20, 8], 8.123456789);
  const editor = await open(page, drawing);
  const svg = editor.locator('.geo-active > svg');
  const pick = await at(svg, 28.123456789, 8);
  await page.mouse.click(pick.x, pick.y);
  const selector = editor.getByLabel('重叠对象');
  await expect(selector).toBeVisible();
  const bounds = (await selector.boundingBox())!;
  expect(
    Math.min(Math.abs(bounds.x - pick.x), Math.abs(bounds.x + bounds.width - pick.x)),
  ).toBeLessThan(25);
  expect(Math.abs(bounds.y - pick.y)).toBeLessThan(56);
  await selector.selectOption('ring-two');
  const properties = editor.getByRole('dialog', { name: '对象属性' });
  await button(properties, '编辑属性').click();
  await expect(properties.getByLabel('半径 (mm)')).toHaveValue('8.1235');
  const confirm = button(properties, '确认属性');
  await expect(confirm).toBeInViewport();
  await confirm.click();
  expect(await read(page)).toEqual(drawing);
  await button(properties, '关闭对象属性').click();
  await button(editor, '视图/设置').click();
  const settings = editor.getByRole('dialog', { name: '视图与设置' });
  await expect(settings.getByLabel('编辑器主题').locator('..')).toHaveCSS('white-space', 'nowrap');
});
