import { expect, test } from '@playwright/test';
import { createDocument, serializeGeometryDocument } from '@tuheng/geometry-core';
import { setup } from './editor-fixture';

test('a drawing read started before a host revision cannot replace the newer document', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name !== 'pending.json') return read.call(this);
      await new Promise<void>((resolve) => {
        document.addEventListener('resume-drawing-read', () => resolve(), { once: true });
        document.documentElement.dataset.drawingRead = 'pending';
      });
      const text = await read.call(this);
      document.documentElement.dataset.drawingRead = 'finished';
      return text;
    };
  });
  await setup(page);
  const editor = page.locator('[data-editor="a"]');
  const entities = () => page.evaluate(() => window.editorFixture.documents()[0]?.entities);
  const initial = await entities();
  await editor.getByLabel('加载几何 JSON', { exact: true }).setInputFiles({
    name: 'pending.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeGeometryDocument(createDocument('ISOMETRIC'))),
  });
  await expect(page.locator('html')).toHaveAttribute('data-drawing-read', 'pending');

  await page.evaluate(() => window.editorFixture.external());
  await expect.poll(entities).not.toEqual(initial);
  const updated = await entities();
  await page.evaluate(() => document.dispatchEvent(new Event('resume-drawing-read')));
  await expect(page.locator('html')).toHaveAttribute('data-drawing-read', 'finished');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  expect(await entities()).toEqual(updated);
  await expect(editor.getByText('图纸已载入', { exact: true })).toHaveCount(0);
});

test('lifting an uncaptured third touch leaves two-finger zoom active', async ({ page }) => {
  await setup(page);
  const canvas = page.locator('[data-editor="a"] svg[aria-label="统一展开图绘图区"]');
  const bounds = await canvas.boundingBox();
  if (!bounds) throw Error('Expected the drawing viewport to be visible');
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const touch = (name: 'pointerdown' | 'pointermove' | 'pointerup', pointerId: number, x: number) =>
    canvas.dispatchEvent(name, {
      pointerId,
      pointerType: 'touch',
      button: 0,
      buttons: name === 'pointerup' ? 0 : 1,
      clientX: center.x + x,
      clientY: center.y,
    });
  const initial = await canvas.getAttribute('viewBox');
  await touch('pointerdown', 1, -45);
  await touch('pointerdown', 2, 45);
  await expect(canvas).toHaveAttribute('data-interaction', 'pinching');
  await touch('pointerdown', 3, 0);
  await touch('pointerup', 3, 0);
  await expect(canvas).toHaveAttribute('data-interaction', 'pinching');
  await touch('pointermove', 2, 85);
  await expect.poll(() => canvas.getAttribute('viewBox')).not.toBe(initial);
  await touch('pointerup', 1, -45);
  await touch('pointerup', 2, 85);
  await expect(canvas).toHaveAttribute('data-interaction', 'idle');
});
