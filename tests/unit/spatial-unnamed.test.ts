import { describe, expect, it } from 'vitest';
import {
  addDrawing,
  auditDrawing,
  createDocument,
  reconstructDrawing3D,
} from '@tuheng/geometry-core';
import type { GeometryDocument } from '@tuheng/contracts';

type XYZ = [number, number, number];
type Sheet = 'VHW_PROJECTION' | 'THREE_VIEW' | 'VH_PROJECTION';

function drawProjection(type: Sheet, vertices: XYZ[], edges: [number, number][]) {
  let doc = createDocument(type);
  for (const [i, view] of doc.views.entries()) {
    const points = vertices.map((p) => ({
      x: p[i === 2 ? 1 : 0] * view.signs[0],
      y: p[i === 1 ? 1 : 2] * view.signs[1],
    }));
    if (!edges.length)
      for (const p of points) doc = addDrawing(doc, 'point', view.id, [p], 'student');
    for (const [a, b] of edges) {
      const coords = i === 1 ? [points[b], points[a]] : [points[a], points[b]];
      doc =
        points[a].x === points[b].x && points[a].y === points[b].y
          ? addDrawing(doc, 'point', view.id, [points[a]], 'student')
          : addDrawing(doc, 'segment', view.id, coords, 'student');
    }
  }
  return doc;
}

function scene(doc: GeometryDocument) {
  const r = reconstructDrawing3D(doc);
  if (!r.ok || r.scene.kind !== 'DESCRIPTIVE_GEOMETRY')
    throw Error(r.ok ? '应生成画法几何场景' : r.reason);
  expect(r.audit.status).toBe('PASS');
  return r.scene;
}

describe('手工绘制的无名正投影', () => {
  it.each(['VH_PROJECTION', 'VHW_PROJECTION', 'THREE_VIEW'] as const)(
    '%s 根据三等关系匹配正反绘制的线段，忽略局部自动编号',
    (type) => {
      const vertices: XYZ[] = [
        [5, 9, 8],
        [14, 6, 12],
      ];
      const doc = drawProjection(type, vertices, [[0, 1]]);
      const s = scene(doc);
      expect(s.points.map((p) => p.name)).toEqual(['A', 'B']);
      expect(s.points.map((p) => p.position)).toEqual(vertices);
      expect(s.segments).toHaveLength(1);
      expect(s.projectionRays).toHaveLength(doc.views.length * 2);
      expect(
        doc.entities.filter((e) => e.kind === 'point').every((p) => /^P\d+$/.test(p.name)),
      ).toBe(true);
    },
  );
  it.each([
    ['VHW_PROJECTION', [3, 8, 7], [3, 15, 7]], // 正垂线
    ['THREE_VIEW', [3, 8, 7], [3, 8, 19]], // 铅垂线
    ['THREE_VIEW', [3, 8, 7], [14, 8, 7]], // 侧垂线
    ['VH_PROJECTION', [3, 8, 7], [3, 15, 7]],
    ['VH_PROJECTION', [3, 8, 7], [3, 8, 19]],
    ['THREE_VIEW', [3, 8, 7], [3, 15, 19]], // X 相同，侧面斜线消除配对歧义
  ] as [Sheet, XYZ, XYZ][])('从积聚或重复投影恢复 %s %j 到 %j', (type, a, b) => {
    const s = scene(drawProjection(type, [a, b], [[0, 1]]));
    expect(s.segments).toHaveLength(1);
    expect(s.points.map((p) => p.position)).toEqual(expect.arrayContaining([a, b]));
    expect(new Set(s.points.map((p) => p.id)).size).toBe(2);
  });
  it.each([false, true])(
    '重合端点按几何关系组成三角形或过两相交直线的平面（闭合 %s）',
    (closed) => {
      const edges: [number, number][] = [
        [0, 1],
        [1, 2],
      ];
      if (closed) edges.push([2, 0]);
      const s = scene(
        drawProjection(
          'THREE_VIEW',
          [
            [2, 6, 9],
            [11, 15, 4],
            [19, 9, 13],
          ],
          edges,
        ),
      );
      expect(s.points).toHaveLength(3);
      expect(s.segments).toHaveLength(closed ? 3 : 2);
      expect(s.faces.map((f) => f.kind)).toContain(closed ? 'POLYGON' : 'SPANNED');
    },
  );
  it.each([1, 2])('同一积聚点支持相连的多段垂线，变化轴 %s', (axis) => {
    const points: XYZ[] = [5, 12, 19].map((v) => (axis === 1 ? [3, v, 7] : [3, 7, v]));
    const s = scene(
      drawProjection('VH_PROJECTION', points, [
        [0, 1],
        [1, 2],
      ]),
    );
    expect(s.points.map((p) => p.position)).toEqual(expect.arrayContaining(points));
    expect(s.segments).toHaveLength(2);
  });
  it('识别独立空间点；三面使用折线图元时保留二维来源', () => {
    const verts: XYZ[] = [
      [2, 6, 9],
      [11, 15, 4],
      [19, 9, 13],
    ];
    expect(scene(drawProjection('VH_PROJECTION', verts, [])).points).toHaveLength(3);
    const doc = drawProjection('THREE_VIEW', verts, []);
    const polylines = doc.views.map((v) => ({
      id: v.id + '-poly',
      viewId: v.id,
      kind: 'polyline' as const,
      layerId: 'answer',
      lineStyle: 'ANSWER_VISIBLE' as const,
      fitStatus: 'UNFITTED' as const,
      points: doc.entities
        .filter((e) => e.kind === 'point')
        .filter((p) => p.viewId === v.id)
        .map((p) => p.position),
    }));
    doc.entities = polylines;
    const s = scene(doc);
    expect(s.segments).toHaveLength(2);
    expect(s.sourceViewMapping.map((v) => v.entityIds)).toEqual(polylines.map((p) => [p.id]));
    // All three paths still share edge AB, but W connects A to C instead of B to C.
    const w = polylines[2];
    w.points = [w.points[1], w.points[0], w.points[2]];
    expect(auditDrawing(doc).checks.some((c) => c.detail.includes('未形成对应连线'))).toBe(true);
  });
  it('开放空间线中含不可见投影时仍按端点和投影关系匹配', () => {
    const doc = drawProjection(
      'THREE_VIEW',
      [
        [2, 6, 9],
        [11, 15, 4],
      ],
      [[0, 1]],
    );
    const edge = doc.entities.find((e) => e.kind === 'segment')!;
    edge.lineStyle = 'ANSWER_HIDDEN';
    edge.appearance = { pattern: 'DASHED' };
    expect(scene(doc).segments).toHaveLength(1);
  });
  it.each([
    [1, 'x', '长对正'],
    [2, 'y', '高平齐'],
    [2, 'x', '宽相等'],
  ] as const)('诊断面 %s 的 %s 错位', (view, c, title) => {
    const doc = drawProjection(
      'THREE_VIEW',
      [
        [3, 9, 8],
        [14, 6, 12],
      ],
      [[0, 1]],
    );
    for (const p of doc.entities)
      if (p.viewId === doc.views[view].id && p.kind === 'point') p.position[c] += 1;
    const r = auditDrawing(doc);
    expect(r).toMatchObject({
      status: 'FAIL',
      canReconstruct3D: false,
      reconstructionKind: 'DESCRIPTIVE_GEOMETRY',
    });
    expect(
      r.checks.some(
        (check) =>
          check.title === title && check.detail.includes('1.000 mm') && check.markers.length >= 2,
      ),
    ).toBe(true);
  });
  it('仅两面且 X 相同的两个不同端点没有唯一方向', () => {
    const r = auditDrawing(
      drawProjection(
        'VH_PROJECTION',
        [
          [3, 8, 7],
          [3, 15, 19],
        ],
        [[0, 1]],
      ),
    );
    expect(r.canReconstruct3D).toBe(false);
    expect(r.checks.some((c) => c.detail.includes('不唯一'))).toBe(true);
  });
});
