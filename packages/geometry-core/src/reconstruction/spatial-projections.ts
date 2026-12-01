/* 空间重建先按显式投影组、同名点或唯一对齐建立对应。歧义保留为审核问题。 */
import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import { cross, distance, sub } from '../vectors';
import {
  directionOf,
  orthographic,
  type DrawingView,
  type ProjectionDirection,
} from '../projection-coordinates';
import { localToSheet } from '../sheet';

import {
  pointName,
  projectionWire,
  type ProjectedPoint,
  type SpatialProjection,
  type SpatialPoint,
} from './spatial-wire';
import { matchProjectionNodes, spatialSegments } from './spatial-matching';
export {
  type SpatialPoint,
  spatialRole,
  type SpatialRole,
  type ProjectionSource,
  type SpatialProjection,
} from './spatial-wire';

type Issue = {
  axis?: 'x' | 'y' | 'z';
  detail: string;
  points: SpatialProjection[];
};
export type SpatialProjectionAnalysis = {
  points: SpatialPoint[];
  segments: ReturnType<typeof spatialSegments>['segments'];
  issues: Issue[];
  unmatched: SpatialProjection[];
  views: { direction: ProjectionDirection; view: DrawingView }[];
};
function projectionGuides(
  doc: GeometryDocument,
  entities: ReadonlyMap<string, GeometryEntity>,
  groupPairs: ReadonlySet<string>,
) {
  const guides = doc.entities.flatMap((entity) => {
    if (entity.lineStyle !== 'CONSTRUCTION') return [];
    const onSheet = (point: Vec2) => localToSheet(doc, entity.viewId, point);
    if (entity.kind === 'line' && entity.scope === 'SHEET')
      return [
        {
          from: onSheet(entity.anchor),
          to: onSheet({
            x: entity.anchor.x + entity.direction.x,
            y: entity.anchor.y + entity.direction.y,
          }),
          finite: false,
        },
      ];
    if (entity.kind === 'polyline' && entity.points.length === 2)
      return [{ from: onSheet(entity.points[0]), to: onSheet(entity.points[1]), finite: true }];
    if (entity.kind !== 'segment') return [];
    const a = entities.get(entity.startPoint),
      b = entities.get(entity.endPoint);
    return a?.kind === 'point' && b?.kind === 'point'
      ? [{ from: onSheet(a.position), to: onSheet(b.position), finite: true }]
      : [];
  });
  const tolerance = doc.settings.tolerance;
  return (front: SpatialProjection, top: SpatialProjection) => {
    if (groupPairs.has(JSON.stringify([front.entityId, top.entityId]))) return 2;
    const a = localToSheet(doc, front.viewId, front.position);
    const b = localToSheet(doc, top.viewId, top.position);
    let best = 0;
    for (const { from, to, finite } of guides) {
      if (Math.abs(from.x - to.x) > tolerance) continue;
      if (finite) {
        if (
          (distance(a, from) <= tolerance && distance(b, to) <= tolerance) ||
          (distance(b, from) <= tolerance && distance(a, to) <= tolerance)
        )
          best = Math.max(best, 2);
      } else {
        const direction = sub(to, from);
        const length = Math.hypot(direction.x, direction.y);
        if (
          length &&
          [a, b].every((p) => Math.abs(cross(direction, sub(p, from))) <= tolerance * length)
        )
          best = Math.max(best, 1);
      }
    }
    return best;
  };
}

export function analyzeSpatialProjections(
  doc: GeometryDocument,
  baseViews: DrawingView[],
  openDrawing: boolean,
  triangleDrawing = false,
): SpatialProjectionAnalysis | undefined {
  if (!orthographic(doc)) return;
  const views = baseViews.flatMap((view) => {
    const direction = directionOf(view);
    return direction ? [{ direction, view }] : [];
  });
  if (!openDrawing && !triangleDrawing && !doc.projectionGroups.some((g) => g.kind === 'POINT')) {
    const directions = new Map(views.map(({ direction, view }) => [view.id, direction]));
    if (
      !doc.entities.some((e) => {
        const direction = directions.get(e.viewId);
        return direction && e.kind === 'point' && pointName(e, direction).primed;
      })
    )
      return;
  }
  const entities = new Map(doc.entities.map((e) => [e.id, e]));
  const { nodes: projected, wires, keys } = projectionWire(doc, views);
  const named = new Map<string, ProjectedPoint[]>();
  for (const point of projected) {
    if (!point.name) continue;
    const list = named.get(point.name) ?? [];
    list.push(point);
    named.set(point.name, list);
  }
  const groupPairs = new Set<string>();
  for (const group of doc.projectionGroups) {
    if (group.kind !== 'POINT') continue;
    const byView = group.entityIds.map((id) => projected.find((p) => p.nodeId === keys.get(id)));
    const front = byView.find((point) => point?.direction === 'V');
    const top = byView.find((point) => point?.direction === 'H');
    if (front && top) groupPairs.add(JSON.stringify([front.entityId, top.entityId]));
  }
  const namedPairs = [...named.values()].filter(
    (group) =>
      group.some(({ direction }) => direction === 'V') &&
      group.some(({ direction }) => direction === 'H'),
  );
  const hasExplicitNames = namedPairs.some((group) => group.some(({ primed }) => primed));
  const explicit = hasExplicitNames || groupPairs.size > 0;
  if (
    !explicit &&
    (!(openDrawing || triangleDrawing) ||
      !['V', 'H'].every((d) => projected.some((p) => p.direction === d)))
  )
    return;
  const tolerance = doc.settings.tolerance;
  const issues: Issue[] = [];
  const points: SpatialPoint[] = [];
  const used = new Set<string>();
  const close = (a: number, b: number) => Math.abs(a - b) <= tolerance;
  const left = projected.filter(({ direction }) => direction === 'W');
  const push = (a: ProjectedPoint, b: ProjectedPoint, name = '', w?: ProjectedPoint) => {
    used.add(a.nodeId);
    used.add(b.nodeId);
    if (w) used.add(w.nodeId);
    const x = a.projected.x,
      y = b.projected.y,
      z = a.projected.y;
    if (!close(x, b.projected.x))
      issues.push({
        axis: 'x',
        detail: `${name} 的 V 面与 H 面端点未长对正，X 偏差 ${Math.abs(x - b.projected.x).toFixed(3)} mm。`,
        points: [a, b],
      });
    if (w && !close(z, w.projected.y))
      issues.push({
        axis: 'z',
        detail: `${name} 的 V 面与 W 面端点未高平齐，Z 偏差 ${Math.abs(z - w.projected.y).toFixed(3)} mm。`,
        points: [a, w],
      });
    if (w && !close(y, w.projected.x))
      issues.push({
        axis: 'y',
        detail: `${name} 的 H 面与 W 面端点未宽相等，Y 偏差 ${Math.abs(y - w.projected.x).toFixed(3)} mm。`,
        points: [b, w],
      });
    const side = w
      ? [w]
      : left.filter((p) => !p.name && close(p.projected.x, y) && close(p.projected.y, z));
    if (side.length === 1) used.add(side[0].nodeId);
    points.push({
      id: JSON.stringify([a.nodeId, b.nodeId]),
      name,
      position: [x, y, z],
      role:
        a.role === 'PROBLEM' && b.role === 'PROBLEM'
          ? 'PROBLEM'
          : a.role === 'CONSTRUCTION' || b.role === 'CONSTRUCTION'
            ? 'CONSTRUCTION'
            : 'ANSWER',
      projections: side.length === 1 ? [a, b, side[0]] : [a, b],
    });
  };
  for (const [name, group] of named) {
    const [v, h, w] = (['V', 'H', 'W'] as const).map((axis) =>
      group.filter((p) => p.direction === axis),
    );
    if ([v, h, w].some((items) => items.length > 1)) {
      issues.push({
        detail: `${name} 在同一个投影面中有多个同名点，无法唯一配对。`,
        points: group,
      });
    } else if (v.length && h.length) {
      push(v[0], h[0], name, w[0]);
    }
  }

  const guideRank = projectionGuides(doc, entities, groupPairs);
  const front = projected.filter((p) => p.direction === 'V' && !used.has(p.nodeId));
  const top = projected.filter((p) => p.direction === 'H' && !used.has(p.nodeId));
  const availableSide = left.filter((p) => !used.has(p.nodeId));
  for (const { a, b, w } of matchProjectionNodes(
    front,
    top,
    availableSide,
    wires,
    tolerance,
    guideRank,
    (a, b) => groupPairs.has(JSON.stringify([a.entityId, b.entityId])),
  ))
    push(a, b, a.name ?? b.name, w);
  const unmatched = projected.filter((p) => !used.has(p.nodeId));
  if (!explicit) {
    const nearest = (p: ProjectedPoint, others: ProjectedPoint[]) =>
      others.reduce((a, b) =>
        Math.abs(p.projected.x - a.projected.x) <= Math.abs(p.projected.x - b.projected.x) ? a : b,
      );
    for (const p of unmatched.filter((p) => p.direction !== 'W')) {
      const other = nearest(
        p,
        projected.filter((q) => q.direction === (p.direction === 'V' ? 'H' : 'V')),
      );
      const gap = Math.abs(other.projected.x - p.projected.x);
      if (gap > tolerance)
        issues.push({
          axis: 'x',
          detail: `V 面与 H 面端点未长对正，X 偏差 ${gap.toFixed(3)} mm。`,
          points: [p, other],
        });
      else
        issues.push({
          detail: '端点投影对应不唯一，请补充侧面投影、投影连线或同名点。',
          points: [p, other],
        });
    }
    for (const w of unmatched.filter((p) => p.direction === 'W')) {
      if (!points.length) break;
      const nearest = points.reduce((a, b) =>
        Math.hypot(a.position[1] - w.projected.x, a.position[2] - w.projected.y) <=
        Math.hypot(b.position[1] - w.projected.x, b.position[2] - w.projected.y)
          ? a
          : b,
      );
      for (const [axis, delta, title, source] of [
        [
          'z',
          Math.abs(nearest.position[2] - w.projected.y),
          'V 面与 W 面端点未高平齐',
          nearest.projections[0],
        ],
        [
          'y',
          Math.abs(nearest.position[1] - w.projected.x),
          'H 面与 W 面端点未宽相等',
          nearest.projections[1],
        ],
      ] as const)
        if (delta > tolerance)
          issues.push({
            axis,
            detail: `${title}，偏差 ${delta.toFixed(3)} mm。`,
            points: [source, w],
          });
    }
  }
  const names = new Set(projected.flatMap((p) => (p.name ? [p.name] : [])));
  let index = 0;
  for (const point of points)
    if (!point.name) {
      do {
        let n = ++index,
          name = '';
        while (n) {
          n--;
          name = String.fromCharCode(65 + (n % 26)) + name;
          n = Math.floor(n / 26);
        }
        point.name = name;
      } while (names.has(point.name));
      names.add(point.name);
    }
  const { segments, covered } = spatialSegments(points, wires, tolerance);
  if (
    !explicit &&
    triangleDrawing &&
    !openDrawing &&
    (points.length !== 3 || unmatched.length || issues.length || segments.length !== 3)
  )
    return;
  if (!explicit && !issues.length) {
    const missing = wires.filter((e) => e.role !== 'CONSTRUCTION' && !covered.has(e));
    if (missing.length) {
      const ends = new Set(missing.flatMap((e) => e.ends));
      issues.push({
        detail: '同一空间线段的端点在各投影面未形成对应连线，请核对高亮端点。',
        points: projected.filter((p) => ends.has(p.nodeId)),
      });
    }
  }
  return { points, issues, unmatched, views, segments };
}
