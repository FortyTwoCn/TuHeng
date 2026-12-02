import { describe, expect, it } from 'vitest';
import { GeometryDocument, type Vec2 } from '@tuheng/contracts';
import {
  addProjectionAxis,
  createDocument,
  distance,
  reconstructSolid3D,
  surfacesAtEntityPoint,
} from '@tuheng/geometry-core';
import { sampleContourPaths } from '../../packages/geometry-core/src/audit/contour-sampling';
import { indexSurfaceInk } from '../../packages/geometry-core/src/reconstruction/surface-ink';
import {
  measureInk,
  mergeSurfaceInk,
} from '../../packages/geometry-core/src/reconstruction/surface-linked-spans';
import { boxDrawing, outline, projectedCircle } from '../drawing-projection-fixtures';
import { earDrawing, planeAt } from '../surface-span-fixture';

function reconstruct(doc: GeometryDocument) {
  const result = reconstructSolid3D(doc);
  if (!result.ok) throw Error(result.reason);
  return result.solid;
}
const xy = (x: number, y: number) => ({ x, y });
const local = (p: Vec2) => p;

describe('精确投影子区间', () => {
  const doc = earDrawing(),
    mesh = reconstruct(doc);
  const ear = mesh.surfaces.find((s) => planeAt(mesh, s.id) === 'y=32')!;
  it('正面长实线、虚线裁到耳板边界，触及的端点独立关联', () => {
    const spans = ear.linkedSpansByView['view-0'];
    for (const [entityId, points, startLength] of [
      ['v-ramp-3', [xy(22, 63), xy(10, 63)], 15],
      ['v-slot-2', [xy(68, 10), xy(22, 10)], 10],
    ] as const) {
      expect(spans.filter((s) => s.entityId === entityId)).toMatchObject([
        { entityId, points, startLength, fullEntity: false, t1: 1 },
      ]);
      expect(ear.fullLinkedEntityIds).not.toContain(entityId);
      expect(ear.linkedEntityIds).toContain(entityId);
    }
    expect(ear.fullLinkedEntityIds).toEqual(
      expect.arrayContaining(['v-ramp-p3', 'v-slot-p3', 'v-slot-p2']),
    );
    for (const id of ['v-ramp-p2', 'v-slot-p1']) expect(ear.linkedEntityIds).not.toContain(id);
    expect(spans.find((s) => s.entityId === 'v-through-hole')?.fullEntity).toBe(true);
    expect(spans.find((s) => s.entityId === 'v-ear-fillet')?.fullEntity).toBe(true);
    expect(ear.linkedSpansByView['view-1']).toMatchObject([
      { entityId: 'h-ear-3', fullEntity: true, points: [xy(10, -32), xy(68, -32)] },
    ]);
    const side = ear.linkedSpansByView['view-2'];
    expect(side.every((s) => s.fullEntity && s.points.every((p) => p.x === 32))).toBe(true);
    expect(
      side
        .map((s) => s.points.map((p) => Number(p.y.toFixed(5))).sort((a, b) => a - b))
        .sort((a, b) => a[0] - b[0]),
    ).toEqual([
      [10, 24.05882],
      [24.05882, 63],
      [63, 73],
    ]);
  });
  it.each([
    ['v-ramp-3', 16, 63, ['y=0', 'y=22', 'y=32', 'y=53', 'z=63']],
    ['v-ramp-3', 30, 63, ['y=0', 'y=10', 'y=43', 'y=53', 'z=63']],
    ['v-slot-2', 45, 10, ['y=10', 'y=22', 'y=32', 'y=43', 'z=10']],
    ['v-slot-2', 73, 10, ['y=10', 'y=43', 'z=10']],
  ] as const)('%s 在 (%d,%d) 只命中经该点的物理平面', (id, x, y, expected) => {
    const owners = surfacesAtEntityPoint(mesh, id, 'view-0', xy(x, y), 0.05);
    expect(owners.map((i) => planeAt(mesh, i)).sort()).toEqual(expected);
    expect(surfacesAtEntityPoint(mesh, id, 'view-1', xy(x, y), 0.05)).toEqual([]);
  });
  it('分界点同时命中相邻面；离开图元和查询异位端点时清空', () => {
    const at = (x: number) => surfacesAtEntityPoint(mesh, 'v-ramp-3', 'view-0', xy(x, 63), 0.05);
    expect(new Set(at(22))).toEqual(new Set([...at(16), ...at(30)]));
    expect(surfacesAtEntityPoint(mesh, 'v-ramp-3', 'view-0', xy(16, 64), 0.05)).toEqual([]);
    expect(surfacesAtEntityPoint(mesh, 'v-ramp-p3', 'view-0', xy(10, 63), 0.05)).toContain(ear.id);
    expect(surfacesAtEntityPoint(mesh, 'v-ramp-p3', 'view-0', xy(22, 63), 0.05)).toEqual([]);
  });
  it.each([
    ['V1', 1, 0, 23.2, 10],
    ['H1', 0, -8, 4, 0],
  ] as const)('%s 斜轴上的超长线段只保留箱顶投影', (name, retained, lo, hi, y) => {
    const drawing = addProjectionAxis(
      boxDrawing(),
      {
        name: 'X1',
        viewName: name,
        method: 'FREE',
        retainedViewId: 'view-' + retained,
        replacedViewId: 'view-' + (1 - retained),
        parentId: null,
        anchor: xy(0, 0),
        through: xy(-3, -4),
        side: 1,
        referenceEntityId: null,
      },
      'student',
    );
    const [id] = outline(
      drawing,
      3,
      'aux-long',
      [
        [hi + 4, y],
        [lo - 6, y],
      ],
      false,
    );
    const snapshot = structuredClone(drawing),
      solid = reconstruct(drawing);
    const top = solid.surfaces.find((s) => s.normal?.[2] === 1)!;
    const viewId = drawing.views[3].id;
    const [span] = top.linkedSpansByView[viewId];
    expect(span).toMatchObject({ entityId: id, fullEntity: false });
    expect(span.points).toHaveLength(2);
    expect(distance(span.points[0], xy(hi, y))).toBeLessThan(1e-8);
    expect(distance(span.points[1], xy(lo, y))).toBeLessThan(1e-8);
    expect(surfacesAtEntityPoint(solid, id, viewId, xy(hi + 2, y), 0.05)).not.toContain(top.id);
    expect(drawing).toEqual(snapshot);
  });
  it('同一辅助面上的长线和半圆分别裁到耳板直边和四分之一圆角', () => {
    const drawing = addProjectionAxis(
      { ...createDocument('THREE_VIEW'), entities: earDrawing().entities },
      {
        name: 'X1',
        viewName: 'V1',
        method: 'FREE',
        retainedViewId: 'view-1',
        replacedViewId: 'view-0',
        parentId: null,
        anchor: xy(0, 0),
        through: xy(-1, 0),
        side: 1,
        referenceEntityId: null,
      },
      'student',
    );
    const [line] = outline(
      drawing,
      3,
      'long',
      [
        [45, 63],
        [0, 63],
      ],
      false,
    );
    const arc = projectedCircle(drawing, 3, 'half', [53, 58], 15, { startAngle: 0, sweep: 180 });
    const solid = reconstruct(GeometryDocument.parse(drawing));
    const face = solid.surfaces.find((f) => planeAt(solid, f.id) === 'y=32')!;
    const view = drawing.views[3].id;
    const spans = face.linkedSpansByView[view];
    expect(spans).toHaveLength(2);
    expect(spans.find((s) => s.entityId === line)).toMatchObject({
      points: [xy(22, 63), xy(10, 63)],
      fullEntity: false,
    });
    const fillet = spans.find((s) => s.entityId === arc)!;
    expect(fillet.fullEntity).toBe(false);
    expect(fillet.points[0]).toEqual(xy(68, 58));
    expect(fillet.points.at(-1)).toEqual(xy(53, 73));
    for (const side of [-1, 1]) {
      const delta = 15 / Math.SQRT2,
        p = xy(53 + side * delta, 58 + delta);
      expect(surfacesAtEntityPoint(solid, arc, view, p, 0.05).includes(face.id)).toBe(side === 1);
    }
  });
  it('多个小空隙累计超差时保留断口，重复或反向匹配不计入覆盖长度', () => {
    const drawing = boxDrawing(),
      e = drawing.entities.find((e) => e.id === 'front-1')!;
    const [path] = sampleContourPaths(drawing, [e], 0.05);
    const source = measureInk(path);
    const ranges = [
      { lo: 0, hi: 5 },
      { lo: 5.04, hi: 10 },
      { lo: 10.04, hi: 20 },
      { lo: 1, hi: 4 },
    ];
    const spans = mergeSurfaceInk(source, ranges, 'view-0', local, 0.05);
    expect(spans.map((s) => [s.t0, s.t1, s.fullEntity])).toEqual([
      [0, 0.5, false],
      [10.04 / 20, 1, false],
    ]);
  });
  it.each(['arc', 'circle', 'ellipse', 'curve', 'polyline'] as const)(
    '%s 微段重复、反向和局部截断均按原图元顺序合并',
    (kind) => {
      const drawing = createDocument('THREE_VIEW');
      const id = projectedCircle(
        drawing,
        0,
        'profile',
        [0, 0],
        10,
        kind === 'arc' ? { startAngle: 25, sweep: -150 } : undefined,
      );
      const original = drawing.entities.find((e) => e.id === id)!;
      const base = {
        id,
        viewId: original.viewId,
        layerId: original.layerId,
        lineStyle: original.lineStyle,
      };
      const positions = [xy(0, 0), xy(4, 8), xy(9, 3), xy(12, 7)];
      const nodeIds = positions.map((position, i) => {
        const pointId = 'cp' + i;
        drawing.entities.push({
          ...base,
          kind: 'point',
          id: pointId,
          spatial: null,
          name: '',
          labelVisible: false,
          position,
        });
        return pointId;
      });
      const entity =
        kind === 'ellipse'
          ? {
              ...base,
              kind,
              center: id + '-center',
              majorRadius: 12,
              minorRadius: 6,
              angle: 30,
              startAngle: 15,
              sweep: 290,
            }
          : kind === 'curve'
            ? {
                ...base,
                kind,
                pointIds: nodeIds,
                parameterRange: [0.05, 0.95] as [number, number],
                interpolation: 'CUBIC_HERMITE' as const,
              }
            : kind === 'polyline'
              ? { ...base, kind, points: positions, fitStatus: 'UNFITTED' as const }
              : original;
      drawing.entities = [...drawing.entities.filter((e) => e !== original), entity];
      GeometryDocument.parse(drawing);
      const [path] = sampleContourPaths(drawing, [entity], 0.01);
      const query = indexSurfaceInk([path], 0.01),
        source = measureInk(path);
      const first = path.points[0],
        second = path.points[1];
      const middle = xy((first.x + second.x) / 2, (first.y + second.y) / 2);
      const intervals = [
        ...query(middle, second).values(),
        ...query(second, middle).values(),
        ...query(path.points[2], second).values(),
      ].flat();
      const [part] = mergeSurfaceInk(source, intervals, 'view-0', local, 1e-7);
      expect(part.fullEntity).toBe(false);
      expect(distance(part.points[0], middle)).toBeLessThan(1e-8);
      expect(distance(part.points.at(-1)!, path.points[2])).toBeLessThan(1e-8);
      expect(part.points).toHaveLength(3);
      const coverage = path.points
        .slice(1)
        .flatMap((b, i) => [...query(path.points[i], b).values()].flat());
      expect(mergeSurfaceInk(source, coverage, 'view-0', local, 1e-7)).toMatchObject([
        { fullEntity: true, t0: 0, t1: 1 },
      ]);
      if (kind === 'circle') {
        const seam = mergeSurfaceInk(
          source,
          [
            { lo: 0, hi: 1 },
            { lo: source.length - 2, hi: source.length },
          ],
          'view-0',
          local,
          1e-7,
        );
        expect(seam).toHaveLength(1);
        expect(seam[0].t0).toBeGreaterThan(seam[0].t1);
      }
    },
  );
});
