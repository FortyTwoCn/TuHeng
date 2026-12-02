import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Vec2 } from '@tuheng/contracts';
import { localToSheet, reconstructSolid3D, surfacesAtEntityPoint } from '@tuheng/geometry-core';
import { earDrawing, planeAt } from '../surface-span-fixture';
import { axonometricCamera } from '../../packages/geometry-editor/src/modules/solid3d/scene-camera';
import { projectSolid } from '../../packages/geometry-editor/src/modules/solid3d/solid-view';
import { drawing, openDrawing, showDraftPreview, size } from './solid-preview-fixture';
import { at } from './editor-fixture';
import { choose } from './editor-controls';

test.use({ viewport: { width: 1540, height: 920 }, deviceScaleFactor: 1 });
const evidence = 'docs/evidence/cad-v2-fixes';
const doc = earDrawing(),
  viewId = 'view-0';
const probes = [
  [16, 63],
  [30, 63],
  [45, 10],
  [73, 10],
] as const;
const onSheet = (x: number, y: number) => localToSheet(doc, viewId, { x, y });
const onScreen = (svg: Locator, x: number, y: number) => {
  const p = onSheet(x, y);
  return at(svg, p.x, p.y);
};
async function pixels(page: Page, coordinates: Vec2[]) {
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' }))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return coordinates.map(({ x, y }) => {
    const offset = (Math.floor(y) * info.width + Math.floor(x)) * info.channels;
    return Array.from(data.subarray(offset, offset + 3));
  });
}
const difference = (a: number[], b: number[]) => Math.max(...a.map((n, i) => Math.abs(n - b[i])));
async function ink(element: Locator) {
  return element.evaluate((e) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = getComputedStyle(e).stroke;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
  });
}
async function compareHover(images: Buffer[]) {
  const { width, height } = await sharp(images[0]).metadata();
  const band = 32;
  const layers = images.flatMap((input, i) => {
    const label = Buffer.from(
      '<svg width="' +
        width +
        '" height="' +
        band +
        '"><text x="14" y="23" fill="white" font-family="sans-serif" font-size="18">V (' +
        (i === 0 ? '16' : '30') +
        ', 63)</text></svg>',
    );
    return [
      { input: label, left: 0, top: i * (height + band) },
      { input, left: 0, top: i * (height + band) + band },
    ];
  });
  await sharp({
    create: { width, height: (height + band) * 2, channels: 3, background: '#17232e' },
  })
    .composite(layers)
    .png()
    .toFile(evidence + '/18-hover-split-segment.png');
}

test('7-24 耳板在双主题按子区间着色，跨越同一图元分界时切换实际三维表面', async ({
  page,
}, info) => {
  const result = reconstructSolid3D(doc);
  if (!result.ok) throw Error(result.reason);
  const mesh = result.solid,
    ear = mesh.surfaces.find((s) => planeAt(mesh, s.id) === 'y=32')!;
  await openDrawing(page, doc);
  const canvas = await showDraftPreview(page),
    svg = drawing(page),
    editor = page.locator('.geometry-editor');
  const { width, height } = await size(canvas);
  const modelPoint = projectSolid(mesh, axonometricCamera(mesh), width, height, false).at([
    45, 32, 68,
  ]);
  const entity = (id: string) => svg.locator('[data-entity-id="' + id + '"]');
  const overlay = svg.locator('[data-transient="surface-linked-spans"]');
  await mkdir(evidence, { recursive: true });
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await choose(page, '切换浅色画布');
    await canvas.click({ position: { x: 4, y: 4 } });
    await page.mouse.move(5, 5);
    await expect(canvas).toHaveAttribute('data-highlighted-surfaces', '');
    const sheetPoints = await Promise.all(probes.map(([x, y]) => onScreen(svg, x, y)));
    const before = await pixels(page, sheetPoints);
    await canvas.click({ position: { x: modelPoint.x, y: modelPoint.y } });
    await page.mouse.move(5, 5);
    await expect(canvas).toHaveAttribute('data-highlighted-surfaces', String(ear.id));
    await expect(overlay).toHaveAttribute('pointer-events', 'none');
    for (const [id, x0, x1, z] of [
      ['v-ramp-3', 22, 10, 63],
      ['v-slot-2', 68, 22, 10],
    ] as const) {
      const span = overlay.locator(
        '[data-surface-linked-span=true][data-source-entity-id="' + id + '"]',
      );
      await expect(span).toHaveAttribute('data-view-id', viewId);
      await expect(entity(id)).toHaveAttribute('data-selected', 'false');
      await expect(entity(id)).not.toHaveAttribute('data-model-linked', 'true');
      expect(
        await span.evaluate((e: SVGPolylineElement) =>
          Array.from(e.points, ({ x, y }) => ({ x, y })),
        ),
      ).toEqual([onSheet(x0, z), onSheet(x1, z)]);
      const attrs = await span.evaluate((e) => [
        getComputedStyle(e).strokeWidth,
        getComputedStyle(e).strokeDasharray,
      ]);
      expect(attrs[0]).toBe(
        await entity('v-outer-1').evaluate((e) => getComputedStyle(e).strokeWidth),
      );
      expect(attrs[1]).toBe(await entity(id).evaluate((e) => getComputedStyle(e).strokeDasharray));
      if (id === 'v-slot-2') {
        expect(attrs[1]).not.toBe('none');
        const start = await onScreen(svg, 78, z),
          clipped = await onScreen(svg, x0, z);
        expect(Number(await span.getAttribute('stroke-dashoffset'))).toBeCloseTo(
          Math.hypot(start.x - clipped.x, start.y - clipped.y),
          3,
        );
      }
    }
    for (const id of ['v-ramp-p3', 'v-slot-p3', 'v-slot-p2', 'h-ear-3', 'w-ear-side-1-1'])
      await expect(entity(id)).toHaveAttribute('data-model-linked', 'true');
    for (const id of ['v-ramp-p2', 'v-slot-p1'])
      await expect(entity(id)).not.toHaveAttribute('data-model-linked', 'true');
    const accent = await ink(entity('v-outer-1'));
    const after = await pixels(page, sheetPoints);
    await info.attach(theme + '-sheet-pixels', {
      body: JSON.stringify({ probes, before, after, accent }),
      contentType: 'application/json',
    });
    for (const i of [0, 2]) {
      expect(difference(before[i], accent)).toBeGreaterThan(32);
      expect(difference(after[i], accent), theme + ' ' + probes[i]).toBeLessThan(12);
    }
    for (const i of [1, 3]) {
      expect(after[i]).toEqual(before[i]);
      expect(
        difference(after[i], await ink(entity(i === 1 ? 'v-ramp-3' : 'v-slot-2'))),
      ).toBeLessThan(20);
      expect(difference(after[i], accent)).toBeGreaterThan(32);
    }
    if (theme === 'dark')
      await writeFile(
        evidence + '/18-surface-span-no-overshoot.png',
        await editor.screenshot({ scale: 'css' }),
      );
  }
  // Clear the pinned face so leaving the sheet also verifies restoration to no highlight.
  await canvas.click({ position: { x: 4, y: 4 } });
  const captures: Buffer[] = [],
    colors: number[][] = [];
  for (const x of [16, 30]) {
    const p = await onScreen(svg, x, 63);
    await page.mouse.move(p.x, p.y, { steps: 12 });
    const owners = surfacesAtEntityPoint(mesh, 'v-ramp-3', viewId, { x, y: 63 }, 0.05);
    expect(owners.includes(ear.id)).toBe(x === 16);
    await expect(canvas).toHaveAttribute('data-highlighted-surfaces', owners.join(','));
    await canvas.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    colors.push(
      await canvas.evaluate(
        (c: HTMLCanvasElement, p) =>
          Array.from(
            c
              .getContext('2d')!
              .getImageData(
                Math.floor((p.x * c.width) / c.clientWidth),
                Math.floor((p.y * c.height) / c.clientHeight),
                1,
                1,
              ).data,
          ).slice(0, 3),
        modelPoint,
      ),
    );
    captures.push(await editor.screenshot({ scale: 'css' }));
  }
  expect(difference(colors[0], colors[1])).toBeGreaterThan(20);
  await compareHover(captures);
  await page.mouse.move(5, 5);
  await expect(canvas).toHaveAttribute('data-highlighted-surfaces', '');
  await expect(overlay).toHaveCount(0);
});
