import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { loadGeometryDocument } from '@tuheng/geometry-core';
import { prepareLogin } from './identity-login';
import { choose } from './editor-controls';
import { at } from './editor-fixture';
import { captureCadReconstruction } from './cad-reconstruction-evidence';
import { unjoinedBox } from '../drawing-projection-fixtures';

test.use({ viewport: { width: 1440, height: 900 } });
const svg = (page: Page) => page.getByLabel('统一展开图绘图区');
const preview = (page: Page) => page.getByRole('region', { name: '立体图三维预览' });
const evidence = process.env.CAD_M15_EVIDENCE;
async function openDrawing(page: Page) {
  const email = await prepareLogin(page, 'student', '/geometry');
  await email.fill('student@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await choose(page, '登录');
  await expect(page.locator('.geometry-editor')).toHaveAttribute('data-workspace-ready', 'true');
}
async function generate(page: Page) {
  await choose(page, '格式审核');
  const audit = page.getByRole('complementary', { name: '格式审核面板' });
  await expect(audit.locator('.geo-audit-heading [data-severity]')).toHaveAttribute(
    'data-severity',
    'PASS',
  );
  await audit.getByRole('button', { name: '生成三维模型' }).click();
  await expect(preview(page)).toBeVisible();
}

test('原始 9-28 DXF 经正式导入对话框和计算 Worker 生成实体', async ({ page }, info) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message: unknown,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      if (message && typeof message === 'object' && 'entities' in message) {
        const start = performance.now();
        this.addEventListener(
          'message',
          (e) => {
            if (e.data?.scene?.kind === 'SOLID')
              performance.measure('dxf-worker', { start, end: performance.now() });
          },
          { once: true },
        );
      }
      Reflect.apply(post, this, [message, options]);
    };
  });
  await openDrawing(page);
  await choose(page, '导入 DXF');
  const dialog = page.getByRole('dialog', { name: '导入 DXF' });
  await dialog.getByLabel('选择 DXF 文件').setInputFiles('tests/fixtures/cad/9-28.dxf');
  await dialog.getByRole('button', { name: '导入图形' }).click();
  await expect(dialog).toContainText('已导入 79 个 DXF 对象');
  await expect(dialog).toContainText('零长度');
  await dialog.getByRole('button', { name: '完成' }).click();
  await generate(page);
  await expect(preview(page)).toHaveAttribute('data-scene-kind', 'SOLID');
  await expect(preview(page).locator('summary')).toContainText('46 × 24 × 26 mm');
  const ms = await page.evaluate(() => performance.getEntriesByName('dxf-worker').at(-1)!.duration);
  await info.attach('worker-timing', {
    body: JSON.stringify({ durationMs: ms }),
    contentType: 'application/json',
  });
  expect(ms).toBeLessThan(1500);
  if (evidence) await captureCadReconstruction(page, '13-dxf-solid', evidence);
});

test('手工在三面绘制无名线段并显示六条投影射线', async ({ page }) => {
  await openDrawing(page);
  await page.getByLabel('图纸类型').selectOption('THREE_VIEW');
  for (const [a, b] of [
    [
      [-30, 25],
      [-15, 35],
    ],
    [
      [-15, -20],
      [-30, -10],
    ],
    [
      [10, 25],
      [20, 35],
    ],
  ]) {
    await choose(page, '实线');
    for (const [x, y] of [a, b]) {
      const p = await at(svg(page), x, y);
      await page.mouse.click(p.x, p.y);
    }
    await choose(page, '完成');
  }
  await expect(svg(page).locator('[data-kind=segment]')).toHaveCount(3);
  await generate(page);
  await expect(preview(page)).toHaveAttribute('data-scene-kind', 'DESCRIPTIVE_GEOMETRY');
  const canvas = preview(page).locator('canvas');
  await expect(canvas).toHaveAttribute('data-spatial-points', '2');
  await expect(canvas).toHaveAttribute('data-projection-rays', '6');
  if (evidence) await captureCadReconstruction(page, '13-unnamed-projections', evidence);
});

test('线段夹点释放后共用目标 ID，单次撤销恢复缺口', async ({ page }) => {
  await openDrawing(page);
  const { doc, last, start, loose } = unjoinedBox(3);
  for (const e of doc.entities)
    if (e.kind === 'point') {
      const { signs } = doc.views.find((v) => v.id === e.viewId)!;
      e.position = { x: e.position.x + 8 * signs[0], y: e.position.y + 8 * signs[1] };
    }
  await page.getByLabel('加载几何 JSON').setInputFiles({
    name: 'gap.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  const sheet = svg(page);
  await expect(sheet.locator('[data-entity-id="' + last.id + '"]')).toBeAttached();
  const mid = await at(sheet, -8, 15);
  await page.mouse.click(mid.x, mid.y);
  const grip = sheet.locator('[data-grip-entity="' + last.id + '"] circle[data-cad-grip="end"]');
  await expect(grip).toBeVisible();
  const box = (await grip.boundingBox())!,
    target = await at(sheet, -8, 8);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 1, target.y, { steps: 8 });
  await page.mouse.up();
  await expect(sheet.locator('[data-entity-id="' + loose.id + '"]')).toHaveCount(0);
  const file = page.waitForEvent('download');
  await choose(page, '导出 JSON');
  const joined = loadGeometryDocument(readFileSync(await (await file).path(), 'utf8'));
  expect(joined.entities.find((e) => e.id === last.id)).toMatchObject({ endPoint: start.id });
  await sheet.focus();
  await page.keyboard.press('Control+z');
  await expect(sheet.locator('[data-entity-id="' + loose.id + '"]')).toHaveCount(1);
  await choose(page, '恢复');
  await generate(page);
  await expect(preview(page)).toHaveAttribute('data-scene-kind', 'SOLID');
  if (evidence) await captureCadReconstruction(page, '13-joined-contour', evidence);
});
