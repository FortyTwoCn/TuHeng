import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  decodeDxfBytes,
  importDxfToDocument,
  inspectDrawing,
  point,
  surfacesAtEntityPoint,
  reconstructDrawing3D,
  type ReconstructedSolid3D,
} from '@tuheng/geometry-core';
import { verifyMeshProjections } from '../../packages/geometry-core/src/reconstruction/solid-reprojection';
import { dxfFixture, dxfLine } from '../dxf-fixtures';

const original = decodeDxfBytes(readFileSync('tests/fixtures/cad/9-28.dxf'));

function assertClosed(mesh: ReconstructedSolid3D) {
  const pairs = new Map<string, number[]>();
  for (const triangle of mesh.triangles) {
    expect(new Set(triangle).size).toBe(3);
    for (const [i, a] of triangle.entries()) {
      const b = triangle[(i + 1) % 3],
        key = [Math.min(a, b), Math.max(a, b)].join(',');
      const uses = pairs.get(key) ?? [];
      uses.push(Math.sign(a - b));
      pairs.set(key, uses);
    }
  }
  expect([...pairs.values()].every(([a, b, ...extra]) => b === -a && !extra.length)).toBe(true);
  expect(mesh.vertices.length - pairs.size + mesh.triangles.length).toBe(2 - 2 * 4);
}

describe('外部工程图的投影布局与重建', () => {
  it.each(['center', 'preserve'] as const)(
    '9-28 %s 放置保留三视图、原始单位和图层',
    (placement) => {
      const r = importDxfToDocument(original, { placement, editorType: 'THREE_VIEW' });
      expect(r).toMatchObject({
        importedCount: 79,
        ignoredCount: 1,
        warnings: [{ type: 'LINE', count: 1, message: expect.stringContaining('零长度') }],
      });
      const { views, report } = inspectDrawing(r.document);
      expect(report.checks.every((c) => c.severity === 'PASS')).toBe(true);
      expect(
        views.map((v) => [v.direction, v.boundary.length, v.hidden.length, v.centers.length]),
      ).toEqual([
        ['V', 12, 7, 5],
        ['H', 20, 4, 6],
        ['W', 13, 9, 3],
      ]);
      for (const v of views)
        for (const { entity } of [...v.boundary, ...v.hidden, ...v.centers])
          expect(entity.layerId).toBe(v.direction === 'W' ? 'answer' : 'stem');
      expect(views[2].hidden.some((p) => p.entity.kind === 'curve')).toBe(true);
      const [v, h, w] = views.map((v) => v.bounds!);
      for (const end of ['min', 'max'] as const) {
        expect(h[end].x).toBeCloseTo(v[end].x, 9);
        expect(w[end].y).toBeCloseTo(v[end].y, 9);
        expect(w[end].x).toBeCloseTo(h[end].y, 9);
      }
      const arc = views[0].boundary.find((p) => p.entity.kind === 'arc' && p.entity.radius === 15)!;
      const mid = (v.min.x + v.max.x) / 2,
        quarter = Math.sqrt(15 ** 2 - 6 ** 2);
      for (const [x, z] of [
        [-quarter, 6],
        [quarter, 6],
        [-6, quarter],
        [6, quarter],
      ])
        expect(
          Math.min(...arc.points.map((p) => Math.hypot(p.x - mid - x, p.y - v.min.y - z))),
        ).toBeLessThan(1e-8);
    },
  );

  it('重建四孔闭合流形，并将最终表面的可见棱和遮挡棱回投到全部 65 个图元', () => {
    const { document } = importDxfToDocument(original);
    const start = performance.now(),
      r = reconstructDrawing3D(document);
    expect(performance.now() - start).toBeLessThan(1500);
    if (!r.ok || r.scene.kind !== 'SOLID') throw Error(r.ok ? '应返回实体' : r.reason);
    const mesh = r.scene;
    expect(r.audit.status).toBe('PASS');
    expect(mesh.warnings).toEqual([]);
    expect(mesh.verification).toMatchObject({ explainedEntities: 65, cylindricalCuts: 4 });
    expect(mesh.verification!.coarseBoxes).toBeLessThan(3500);
    mesh.bounds.size.forEach((size, i) => expect(size).toBeCloseTo([46, 24, 26][i], 8));
    // Analytic volume of the annular arch, two flanges and lug, less the flat
    // recess and four cylindrical holes, including the curved exit of the central hole.
    expect(Math.abs(mesh.volumeMm3 - 6651.59847)).toBeLessThan(6);
    assertClosed(mesh);
    const { views } = inspectDrawing(document);
    const ink = mesh.surfaces.flatMap((s) => Object.values(s.linkedSpansByView).flat());
    for (const view of views)
      for (const { entity } of [...view.boundary, ...view.hidden]) {
        const spans = ink.filter((s) => s.entityId === entity.id).sort((a, b) => a.t0 - b.t0);
        let end = 0;
        for (const span of spans) {
          expect(span.t0).toBeLessThanOrEqual(end + 1e-7);
          end = Math.max(end, span.t1);
        }
        expect(end).toBeCloseTo(1, 7);
      }
    const arc = views[0].boundary
      .map((p) => p.entity)
      .find((e) => e.kind === 'arc' && e.radius === 15)!;
    if (arc.kind !== 'arc') throw Error('缺少半径 15 的拱形轮廓');
    const center = point(document, arc.center);
    const face = mesh.surfaces.find(
      (f) =>
        f.normal?.[1] === -1 &&
        f.linkedSpansByView[arc.viewId]?.filter((s) => s.entityId === arc.id).length === 2,
    )!;
    const intervals = face.linkedSpansByView[arc.viewId].filter((s) => s.entityId === arc.id);
    const knots = intervals
      .flatMap((s) => [s.points[0], s.points.at(-1)!])
      .sort((a, b) => a.x - b.x);
    const high = Math.sqrt(15 ** 2 - 6 ** 2);
    for (const [i, [dx, dy]] of [
      [-high, 6],
      [-6, high],
      [6, high],
      [high, 6],
    ].entries()) {
      expect(knots[i].x - center.x).toBeCloseTo(dx, 7);
      expect(knots[i].y - center.y).toBeCloseTo(dy, 7);
    }
    expect(intervals.every((s) => !s.fullEntity && s.points.length > 2)).toBe(true);
    expect(
      surfacesAtEntityPoint(mesh, arc.id, arc.viewId, { x: center.x, y: center.y + 15 }, 0.05),
    ).not.toContain(face.id);
    const exitCurve = views[2].hidden.find((p) => p.entity.kind === 'curve')!.entity;
    expect(ink.filter((s) => s.entityId === exitCurve.id).map((s) => s.fullEntity)).toEqual([
      true,
      true,
    ]);
    // Reverse the visibility of an actual hole wall. The same mesh must now fail verification.
    views[0].boundary.push(views[0].hidden.pop()!);
    expect(verifyMeshProjections(mesh, views, document.settings.tolerance)).toBeUndefined();
  });

  it('无元数据的英寸两视图依包围盒聚类，标注与中心线跟随最近的主体', () => {
    const box = (x: number, y: number, w: number, h: number, layer: string) => {
      const points = [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
      return points.flatMap((p, i) => dxfLine(p, points[(i + 1) % 4], layer));
    };
    const file = dxfFixture(
      [
        ...box(-32, 110, 4, 2, '题干粗实线'),
        ...box(-32, 99, 4, 5, '作答细实线'),
        ...dxfLine({ x: -30, y: 98 }, { x: -30, y: 106 }, '作答中心线'),
        [0, 'TEXT'],
        [8, '作答'],
        [10, -32],
        [20, 98],
        [1, 'H'],
        [40, 0.1],
      ],
      { units: 1 },
    );
    const { document } = importDxfToDocument(file, {
      editorType: 'VH_PROJECTION',
      role: 'teacher',
    });
    const { views } = inspectDrawing(document);
    expect(views.map((v) => v.boundary.length)).toEqual([4, 4]);
    expect(views[1].centers).toHaveLength(1);
    expect(views[1].bounds!.max.x - views[1].bounds!.min.x).toBeCloseTo(101.6);
    expect(views[1].boundary[0].entity).toMatchObject({
      layerId: 'answer',
      appearance: { pattern: 'SOLID', widthMm: 0.25 },
    });
    expect(document.entities.find((e) => e.kind === 'text')?.viewId).toBe(views[1].view.id);
  });
  it('在居中计算前丢弃零半径圆弧、重复顶点折线与亚阈值直线', () => {
    const file = dxfFixture([
      ...dxfLine({ x: 3, y: 5 }, { x: 13, y: 5 }),
      ...dxfLine({ x: 9999, y: 100 }, { x: 9999.00009, y: 100 }),
      [0, 'CIRCLE'],
      [10, 5000],
      [20, 5000],
      [40, 0],
      [0, 'ARC'],
      [10, 5000],
      [20, 5000],
      [40, 0],
      [50, 0],
      [51, 60],
      [0, 'ELLIPSE'],
      [10, 5000],
      [20, 5000],
      [11, 12],
      [21, 0],
      [40, 0],
      [0, 'LWPOLYLINE'],
      [90, 2],
      [10, 500],
      [20, 500],
      [10, 500],
      [20, 500],
    ]);
    const r = importDxfToDocument(file, { editorType: 'ISOMETRIC', placement: 'center' });
    expect(r).toMatchObject({ importedCount: 1, ignoredCount: 5 });
    expect(r.document.entities.filter((e) => e.kind === 'point').map((e) => e.position)).toEqual([
      { x: -5, y: 0 },
      { x: 5, y: 0 },
    ]);
  });
  it('视图内有独立线簇、排布不等距时仍在两个空隙内校准 45° 传宽', () => {
    const diagonal = (x: number, y: number) =>
      dxfLine({ x, y }, { x: x + 2, y: y + 2 }, '答案粗实线');
    const file = dxfFixture([
      ...diagonal(-76, 320),
      ...diagonal(-200, 230),
      ...diagonal(-178, 320),
      ...diagonal(-90, 310),
      ...diagonal(-178, 244),
      ...diagonal(-200, 310),
    ]);
    const { document } = importDxfToDocument(file, { editorType: 'THREE_VIEW' });
    const { views } = inspectDrawing(document);
    expect(views.map((v) => v.boundary.length)).toEqual([2, 2, 2]);
    const [v, h, w] = views.map((v) => v.bounds!);
    expect(h.min.x).toBe(v.min.x);
    expect(w.min.y).toBe(v.min.y);
    expect(w.min.x).toBeCloseTo(h.min.y, 8);
    expect(w.max.x).toBeCloseTo(h.max.y, 8);
    expect(Math.min(v.min.x, v.min.y, w.min.x)).toBeGreaterThan(0);
  });
  it('独立绘图保留中文图层，载有题干后再次导入只能添加作答图元', () => {
    const file = dxfFixture(dxfLine({ x: 3, y: 5 }, { x: 12, y: 7 }, '题干粗实线'));
    const first = importDxfToDocument(file);
    const next = importDxfToDocument(file, { document: first.document, role: 'drawing' });
    const previous = first.document.entities;
    expect(previous.every((e) => e.layerId === 'stem')).toBe(true);
    expect(next.document.entities.slice(0, previous.length)).toEqual(previous);
    expect(next.document.entities.slice(previous.length).every((e) => e.layerId === 'answer')).toBe(
      true,
    );
  });
});
