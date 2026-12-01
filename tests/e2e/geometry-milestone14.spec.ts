import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  addProjectionAxis,
  createDocument,
  loadGeometryDocument,
  localToSheet,
  projectPoint,
  reconstructDrawing3D,
  reconstructSolid3D,
  type ReconstructedSolid3D,
} from '@tuheng/geometry-core';
import type { GeometryDocument } from '@tuheng/contracts';
import {
  pickSolidFace,
  projectSolid,
} from '../../packages/geometry-editor/src/modules/solid3d/solid-view';
import { solidDepth } from '../../packages/geometry-editor/src/modules/solid3d/solid-depth';
import { boxDrawing, outline } from '../drawing-projection-fixtures';
import {
  axonometricCamera,
  sceneProjection,
} from '../../packages/geometry-editor/src/modules/solid3d/scene-camera';
import { prepareLogin } from './identity-login';
import { choose, closePanels, settings } from './editor-controls';
import { at } from './editor-fixture';
import { captureCadReconstruction } from './cad-reconstruction-evidence';

test.use({
  viewport: { width: 1540, height: 920 },
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});
const evidence = 'docs/evidence/cad-v2-fixes',
  camera = { yaw: Math.PI - 0.66, pitch: 0.53, zoom: 1 };
const drawing = (page: Page) => page.getByLabel('统一展开图绘图区');
const preview = (page: Page) => page.getByRole('region', { name: '立体图三维预览' });
async function open(page: Page, doc: GeometryDocument) {
  const email = await prepareLogin(page, 'student', '/geometry');
  await email.fill('student@tuheng.local');
  await page.getByLabel('密码', { exact: true }).fill(process.env.SEED_PASSWORD!);
  await choose(page, '登录');
  await expect(page.locator('.geometry-editor')).toHaveAttribute('data-workspace-ready', 'true');
  await page.getByLabel('加载几何 JSON').setInputFiles({
    name: '投影.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(drawing(page).locator('[data-entity-id]').first()).toBeAttached();
}
async function showDraftPreview(page: Page) {
  await choose(page, '展开立体图 3D');
  await preview(page).getByRole('button', { name: '生成三维模型' }).click();
  await expect(page.locator('.geometry-editor')).toHaveAttribute('data-workspace-mode', 'drafting');
  return preview(page).locator('canvas');
}
async function exported(page: Page) {
  const download = page.waitForEvent('download');
  await choose(page, '导出 JSON');
  return loadGeometryDocument(readFileSync(await (await download).path(), 'utf8'));
}
const size = (canvas: Locator) =>
  canvas.evaluate((c: HTMLCanvasElement) => ({ width: c.clientWidth, height: c.clientHeight }));
async function clickSheet(page: Page, x: number, y: number) {
  const p = await at(drawing(page), x, y);
  await page.mouse.click(p.x, p.y);
}
function samples(mesh: ReconstructedSolid3D, width: number, height: number) {
  const view = projectSolid(mesh, camera, width, height, false);
  for (const surface of mesh.surfaces
    .filter((s) => s.kind === 'PLANAR' && Object.keys(s.linkedByView).length === 3)
    .sort((a, b) => b.triangleIndices.length - a.triangleIndices.length)) {
    const points: { x: number; y: number }[] = [];
    for (const i of surface.triangleIndices) {
      const [a, b, c] = mesh.triangles[i].map((id) => view.points[id]);
      for (const [x, y] of [
        [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3],
        [(a.x + b.x) / 2, (a.y + b.y) / 2],
      ]) {
        const p = { x: Math.floor(x), y: Math.floor(y) };
        if (
          [
            [0, 0],
            [3, 0],
            [-3, 0],
            [0, 3],
            [0, -3],
          ].every(
            ([dx, dy]) =>
              pickSolidFace(mesh, view, p.x + dx + 0.5, p.y + dy + 0.5)?.surfaceId === surface.id,
          )
        )
          points.push(p);
      }
      if (points.length >= 36) break;
    }
    if (points.length >= 15) return { surface, points };
  }
  throw Error('缺少可见的大面积测试表面');
}

async function checkHiddenSelection(
  page: Page,
  canvas: Locator,
  solid: ReconstructedSolid3D,
  surface: number,
  width: number,
  height: number,
) {
  let probes: { x: number; y: number }[] = [],
    turns = 0;
  for (turns = 4; turns <= 24; turns += 4) {
    const view = projectSolid(
      solid,
      { ...camera, yaw: camera.yaw - 0.15 * turns },
      width,
      height,
      false,
    );
    const front = solidDepth(solid, view),
      chosen = solidDepth(solid, view, 'both', new Set([surface]));
    probes = [];
    for (let y = 5; y < height - 5; y += 11)
      for (let x = 5; x < width - 5; x += 11) {
        const i = y * front.width + x;
        if (chosen.owners[i] === surface && front.depths[i] - chosen.depths[i] > 1)
          probes.push({ x, y });
      }
    if (probes.length >= 24) break;
  }
  expect(probes.length).toBeGreaterThanOrEqual(24);
  for (let i = 0; i < turns; i++) await canvas.press('ArrowLeft');
  const pixels = () =>
    canvas.evaluate((c: HTMLCanvasElement, pts) => {
      const ctx = c.getContext('2d')!;
      return pts.map((p) => Array.from(ctx.getImageData(p.x, p.y, 1, 1).data).slice(0, 3));
    }, probes);
  await canvas.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const selected = await pixels();
  await choose(page, '二维-三维联动');
  await expect
    .poll(
      async () =>
        (await pixels()).filter((rgb, i) =>
          rgb.some((value, k) => Math.abs(value - selected[i][k]) > 8),
        ).length / probes.length,
    )
    .toBeGreaterThan(0.9);
  await choose(page, '二维-三维联动');
  for (let i = 0; i < turns; i++) await canvas.press('ArrowRight');
}

for (const backend of ['webgl', 'canvas2d'] as const)
  test(backend + ' 实际像素覆盖共面三角与内部接缝，三视图双向命中', async ({ page }) => {
    if (backend === 'canvas2d')
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          type: string,
          ...args: unknown[]
        ) {
          return type.includes('webgl') ? null : Reflect.apply(original, this, [type, ...args]);
        } as typeof original;
      });
    const doc = loadGeometryDocument(
      readFileSync('docs/geometry-examples/reconstruction/7-24-THREE-VIEW-COMPLETE.json', 'utf8'),
    );
    await open(page, doc);
    const canvas = await showDraftPreview(page);
    await expect(canvas).toHaveAttribute('data-renderer', backend);
    const result = reconstructSolid3D(doc);
    if (!result.ok) throw Error(result.reason);
    const { width, height } = await size(canvas),
      { surface, points } = samples(result.solid, width, height);
    await canvas.click({ position: points[0] });
    await page.mouse.move(5, 5);
    await expect(canvas).toHaveAttribute('data-highlighted-surfaces', String(surface.id));
    await expect(canvas).toHaveAttribute(
      'data-highlighted-faces',
      String(surface.triangleIndices.length),
    );
    const active = drawing(page).locator('[data-selected=true][data-entity-id]');
    expect(
      (
        await active.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-entity-id')))
      ).sort(),
    ).toEqual([...surface.linkedEntityIds].sort());
    // Probe both triangle interiors and shared diagonal midpoints, excluding physical ridges.
    await expect
      .poll(() =>
        canvas.evaluate((node: HTMLCanvasElement, points) => {
          const ctx = node.getContext('2d')!,
            swatch = document.createElement('canvas').getContext('2d')!;
          swatch.fillStyle =
            'hsl(' + getComputedStyle(node).getPropertyValue('--cad-solid-highlight') + ')';
          swatch.fillRect(0, 0, 1, 1);
          const expected = swatch.getImageData(0, 0, 1, 1).data;
          return points.filter(({ x, y }) => {
            const rgb = ctx.getImageData(
              Math.floor(((x + 0.5) * node.width) / node.clientWidth),
              Math.floor(((y + 0.5) * node.height) / node.clientHeight),
              1,
              1,
            ).data;
            return [0, 1, 2].some((i) => Math.abs(rgb[i] - expected[i]) > 4);
          }).length;
        }, points),
      )
      .toBe(0);
    await captureCadReconstruction(page, '14-' + backend + '-surface', evidence);
    const view = projectSolid(result.solid, camera, width, height, false);
    const clearPixels = points.filter((p) =>
      result.solid.surfaceEdges.every(({ vertices: [i, j] }) => {
        const a = view.points[i],
          b = view.points[j],
          dx = b.x - a.x,
          dy = b.y - a.y;
        const t = Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
        );
        return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) > 4;
      }),
    );
    expect(clearPixels.length).toBeGreaterThan(5);
    const interior = () =>
      canvas.evaluate(
        (c: HTMLCanvasElement, p) =>
          Array.from(c.getContext('2d')!.getImageData(p.x, p.y, 1, 1).data),
        clearPixels[0],
      );
    const opaque = await interior();
    await choose(page, '半透明');
    await expect.poll(interior).not.toEqual(opaque);
    // The front and back shell may have different colors. Across an internal seam the
    // translucent pixel should still match its own immediate neighborhood.
    await expect
      .poll(() =>
        canvas.evaluate((node: HTMLCanvasElement, samples) => {
          const ctx = node.getContext('2d')!;
          return Math.max(
            ...samples.map(({ x, y }) => {
              const rgba = ctx.getImageData(x - 1, y - 1, 3, 3).data;
              return Math.max(
                ...[0, 1, 2].map((i) =>
                  Math.abs(
                    rgba[16 + i] - (rgba[4 + i] + rgba[12 + i] + rgba[20 + i] + rgba[28 + i]) / 4,
                  ),
                ),
              );
            }),
          );
        }, clearPixels),
      )
      .toBeLessThan(5);
    if (backend === 'webgl') await captureCadReconstruction(page, '14-translucent', evidence);
    await checkHiddenSelection(page, canvas, result.solid, surface.id, width, height);
    if (backend === 'webgl') {
      await choose(page, '半透明');
      const wall = result.solid.surfaces.find((s) => s.cylinder?.radius === 8.5)!;
      const view = projectSolid(result.solid, camera, width, height, false);
      const samples = wall.triangleIndices.flatMap((i) => {
        const [a, b, c] = result.solid.triangles[i].map((id) => view.points[id]);
        const p = { x: Math.floor((a.x + b.x + c.x) / 3), y: Math.floor((a.y + b.y + c.y) / 3) };
        return [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ].every(
          ([dx, dy]) =>
            pickSolidFace(result.solid, view, p.x + dx, p.y + dy)?.surfaceId === wall.id,
        )
          ? [p]
          : [];
      });
      expect(samples.length).toBeGreaterThan(6);
      await canvas.click({ position: samples[0] });
      await page.mouse.move(5, 5);
      await expect(canvas).toHaveAttribute(
        'data-highlighted-faces',
        String(wall.triangleIndices.length),
      );
      await captureCadReconstruction(page, '14-bore', evidence);
    }
    const line = doc.entities.find(
      (e) =>
        e.kind === 'segment' &&
        result.solid.entityToSurfaceIds[e.id]?.length &&
        !result.solid.entityToSurfaceIds[e.id].includes(surface.id),
    )!;
    const element = drawing(page)
      .locator('[data-entity-id="' + line.id + '"] line')
      .first();
    const midpoint = await element.evaluate((l: SVGLineElement) => {
      const p = l.getPointAtLength(l.getTotalLength() * 0.48).matrixTransform(l.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
    await page.mouse.move(midpoint.x, midpoint.y);
    await expect(canvas).toHaveAttribute(
      'data-highlighted-surfaces',
      result.solid.entityToSurfaceIds[line.id].join(','),
    );
    if (backend === 'webgl') await captureCadReconstruction(page, '14-sheet-hover', evidence);
    await choose(page, '二维-三维联动');
    await expect(canvas).toHaveAttribute('data-highlighted-faces', '0');
  });

test('三次落笔完成换面，在 V1 正交作图并双向点选 a1′', async ({ page }) => {
  const base = createDocument('VH_PROJECTION');
  for (const [v, name, y] of [
    [0, 'a′', 18],
    [1, 'a', -12],
  ] as const)
    base.entities.push({
      kind: 'point',
      id: 'a-' + v,
      name,
      viewId: 'view-' + v,
      layerId: 'answer',
      lineStyle: 'ANSWER_VISIBLE',
      labelVisible: true,
      position: { x: 24, y },
      spatial: null,
    });
  await open(page, base);
  await choose(page, '新增投影面');
  const bar = page.getByRole('dialog', { name: '新增投影面（换面）' });
  await expect(bar).toContainText('X1 / V1');
  await clickSheet(page, -12, -17);
  await clickSheet(page, -6, -9);
  const side = await at(drawing(page), -6, -21);
  await page.mouse.move(side.x, side.y);
  await expect(drawing(page).locator('[data-transient=axis-preview]')).toContainText('X1 → V1');
  await captureCadReconstruction(page, '14-axis-preview', evidence);
  await page.mouse.click(side.x, side.y);
  await expect(bar).toHaveCount(0);
  const doc = await exported(page),
    axis = doc.auxiliarySystems![0],
    id = axis.newViewId;
  const foot = projectPoint(doc, { x: 24, y: 12, z: 18 }, id);
  const world = (x: number, y: number) => localToSheet(doc, id, { x, y });
  await settings(page);
  await page.getByLabel('投影对齐吸附').check();
  await closePanels(page);
  const q = world(foot.x, foot.y);
  await choose(page, '实线');
  await clickSheet(page, q.x, q.y);
  await drawing(page).focus();
  await page.keyboard.press('F8');
  for (const [x, y, label] of [
    [foot.x + 8, foot.y + 0.25, '平行于 X1'],
    [foot.x + 8.25, foot.y - 6, '垂直于 X1'],
  ] as const) {
    const p = world(x, y),
      target = await at(drawing(page), p.x, p.y);
    await page.mouse.move(target.x, target.y);
    await expect(page.locator('[data-snap-feedback]')).toContainText(label);
    if (label.startsWith('垂直')) await captureCadReconstruction(page, '14-axis-snap', evidence);
    await page.mouse.click(target.x, target.y);
  }
  await choose(page, '完成');
  const final = await exported(page),
    lines = final.entities.filter((e) => e.viewId === id && e.kind === 'segment');
  expect(lines).toHaveLength(2);
  const nodes = final.entities.filter((e) => e.kind === 'point').filter((e) => e.viewId === id);
  expect(nodes[0].position.x).toBeCloseTo(foot.x, 6);
  expect(nodes[0].position.y).toBeCloseTo(foot.y, 6);
  expect(nodes[1].position.y).toBeCloseTo(nodes[0].position.y, 6);
  expect(nodes[2].position.x).toBeCloseTo(nodes[1].position.x, 6);
  const canvas = await showDraftPreview(page);
  await expect(canvas).toHaveAttribute('data-auxiliary-feet', 'a1′');
  await expect(canvas).toHaveAttribute('data-projection-rays', '3');
  const scene = reconstructDrawing3D(final);
  if (!scene.ok || scene.scene.kind !== 'DESCRIPTIVE_GEOMETRY') throw Error('缺少空间点');
  const aux = scene.scene.auxiliaryPlanes[0],
    { width, height } = await size(canvas);
  const p = sceneProjection(
    scene.scene.displayBounds,
    axonometricCamera(scene.scene),
    width,
    height,
  ).at(aux.feet[0].foot);
  await page.mouse.move(5, 5);
  await choose(page, '切换浅色画布');
  await page.mouse.move(5, 5);
  await captureCadReconstruction(page, '14-auxiliary-space', evidence);
  await canvas.click({ position: { x: p.x, y: p.y } });
  await page.mouse.move(5, 5);
  for (const entity of ['a-0', 'a-1', nodes[0].id])
    await expect(drawing(page).locator('[data-entity-id="' + entity + '"]')).toHaveAttribute(
      'data-selected',
      'true',
    );
  await captureCadReconstruction(page, '14-auxiliary-linked', evidence);
  const target = await at(drawing(page), q.x, q.y);
  await page.mouse.move(target.x, target.y);
  await expect(canvas).toHaveAttribute('data-highlighted-features', '1');
  await choose(page, '辅助投影面');
  await expect(canvas).toHaveAttribute('data-projection-rays', '2');
  await choose(page, '投影射线');
  await expect(canvas).toHaveAttribute('data-projection-rays', '0');
});

test('实体前后的 V1 按空间深度显示和拾取', async ({ page }) => {
  const doc = addProjectionAxis(
    boxDrawing(),
    {
      name: 'X1',
      viewName: 'V1',
      method: 'FREE',
      retainedViewId: 'view-1',
      replacedViewId: 'view-0',
      parentId: null,
      anchor: { x: -10, y: 0 },
      through: { x: -10, y: -12 },
      side: 1,
      referenceEntityId: null,
    },
    'student',
  );
  outline(
    doc,
    3,
    'aux-top',
    [
      [0, 10],
      [14, 10],
    ],
    false,
  );
  const result = reconstructSolid3D(doc);
  if (!result.ok) throw Error(result.reason);
  await open(page, doc);
  const canvas = await showDraftPreview(page);
  await expect(canvas).toHaveAttribute('data-auxiliary-planes', 'V1');
  const { width, height } = await size(canvas),
    mesh = result.solid,
    view = projectSolid(mesh, axonometricCamera(mesh), width, height, true);
  const { depths, width: stride } = solidDepth(mesh, view);
  const { corners, axisKey } = mesh.auxiliaryPlanes[0],
    points = new Map<boolean, { x: number; y: number }>();
  const [first, second, , fourth] = corners;
  for (let i = 1; i < 49; i++)
    for (let j = 1; j < 49; j++) {
      const u = i / 50,
        v = j / 50,
        p = view.at(
          first.map((n, k) => n + (second[k] - n) * u + (fourth[k] - n) * v) as [
            number,
            number,
            number,
          ],
        );
      const x = Math.floor(p.x),
        y = Math.floor(p.y),
        d = depths[y * stride + x];
      if (!Number.isFinite(d) || Math.abs(p.depth - d) < 0.5) continue;
      const front = p.depth > d;
      if (
        [
          [5, 0],
          [-5, 0],
          [0, 5],
          [0, -5],
        ].every(([dx, dy]) => Number.isFinite(depths[(y + dy) * stride + x + dx]))
      )
        points.set(front, { x, y });
    }
  expect(points.size).toBe(2);
  await choose(page, '投影射线');
  await canvas.click({ position: points.get(false)! });
  await page.mouse.move(5, 5);
  await expect(canvas).toHaveAttribute('data-highlighted-surfaces', /\d/);
  await canvas.click({ position: points.get(true)! });
  await page.mouse.move(5, 5);
  await expect(drawing(page).locator('[data-reference-id="' + axisKey + '"]')).toHaveAttribute(
    'data-model-linked',
    'true',
  );
  await expect(canvas).toHaveAttribute('data-highlighted-surfaces', '');
  await choose(page, '辅助投影面');
  await expect(canvas).toHaveAttribute('data-auxiliary-planes', '');
});

test('在保留面点选参考直线并单击偏置，分别创建平行与垂直轴', async ({ page }) => {
  const doc = createDocument('VH_PROJECTION');
  outline(
    doc,
    1,
    'reference',
    [
      [12, 12],
      [22, 17],
    ],
    false,
  );
  await open(page, doc);
  for (const [method, label] of [
    ['PARALLEL', '平行'],
    ['PERPENDICULAR', '垂直'],
  ] as const) {
    await choose(page, '新增投影面');
    const bar = page.getByRole('dialog', { name: '新增投影面（换面）' });
    await bar.getByLabel('新轴构造').selectOption(method);
    await clickSheet(page, -17, -14.5);
    await expect(bar).toContainText('点击确定轴的位置');
    await clickSheet(page, -11, -21);
    await expect(bar).toHaveCount(0);
    const current = await exported(page),
      axis = current.auxiliarySystems!.at(-1)!;
    expect(axis.method, label).toBe(method);
    expect(axis.referenceEntityId).toBe('reference-1');
    const t = axis.tangent;
    expect(method === 'PARALLEL' ? t.x * 5 - t.y * 10 : t.x * 10 + t.y * 5).toBeCloseTo(0);
  }
});
