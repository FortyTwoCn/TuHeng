/* 按实线外环建立投影视图分面。孔道深度依赖其他视图中成对出现且吻合的隐藏切线。 */
import type { Vec2 } from '@tuheng/contracts';
import type { AuditedDrawingView } from '../audit/audit-view';
import type { ProjectionDirection } from '../projection-coordinates';
import {
  containsContourPoint,
  pathEdges,
  subdividePlanarEdges,
  type ContourEdge,
} from '../audit/drawing-contours';
import { viewAxes3 } from './solid-cell-geometry';
import { bounds3 } from './spatial-math';

export type Interval = [number, number];
export type Plan = ReturnType<typeof makePlan>;

export function makePlan(view: AuditedDrawingView) {
  const direction = view.direction!;
  const paths = [...view.boundary, ...view.hidden];
  const edges = pathEdges(paths);
  const subdivision = subdividePlanarEdges(edges);
  const outer = view.contours.filter(({ hole }) => !hole).map(({ edges }) => edges);
  const byId = new Map(paths.map((path) => [path.entity.id, path]));
  return {
    direction,
    view,
    edges,
    subdivision,
    ink: new Map(
      paths.map(({ entity }) => [
        entity.id,
        view.hidden.some((path) => path.entity.id === entity.id)
          ? ('HIDDEN' as const)
          : ('VISIBLE' as const),
      ]),
    ),
    source: (id: string) => byId.get(id),
    inEnvelope: (point: Vec2) => outer.some((edges) => containsContourPoint(edges, point)),
  };
}

export type Bore = { direction: ProjectionDirection; boundary: ContourEdge[]; depth: Interval };

function tangentSpans(
  plan: Plan,
  axis: number,
  depthAxis: number,
  position: number,
  tolerance: number,
) {
  const [u] = viewAxes3[plan.direction];
  const constant = axis === u ? 'x' : 'y',
    varying = depthAxis === u ? 'x' : 'y';
  const ranges: Interval[] = [];
  for (const { from, to, entityId } of plan.edges) {
    if (
      plan.ink.get(entityId) !== 'HIDDEN' ||
      Math.abs(from[constant] - position) > tolerance ||
      Math.abs(to[constant] - position) > tolerance
    )
      continue;
    ranges.push([Math.min(from[varying], to[varying]), Math.max(from[varying], to[varying])]);
  }
  const merged: Interval[] = [];
  for (const [lo, hi] of ranges.sort(([a], [b]) => a - b)) {
    const last = merged.at(-1);
    if (last && lo <= last[1] + tolerance) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  return merged;
}

export function cylindricalCuts(plans: Plan[], tolerance: number): Bore[] {
  const bores: Bore[] = [];
  for (const plan of plans) {
    const { direction, view } = plan;
    const [u, v, depth] = viewAxes3[direction];
    for (const path of view.boundary) {
      if (path.entity.kind !== 'circle' && path.entity.kind !== 'ellipse') continue;
      // Tangencies have meaning for an interior loop, not the outer wall of a cylinder.
      if (
        !view.contours.some(
          (contour) =>
            !contour.hole &&
            !contour.edges.some(({ entityId }) => entityId === path.entity.id) &&
            containsContourPoint(contour.edges, path.points[0]),
        )
      )
        continue;
      const bounds = bounds3(path.points.map(({ x, y }) => [x, y, 0]));
      const spans: Interval[][] = [];
      for (const other of plans) {
        if (other === plan) continue;
        const [first, second] = viewAxes3[other.direction];
        const axis = first === depth ? second : first;
        const component = axis === u ? 0 : axis === v ? 1 : undefined;
        if (component === undefined) continue;
        const left = tangentSpans(other, axis, depth, bounds.min[component], tolerance);
        const right = tangentSpans(other, axis, depth, bounds.max[component], tolerance);
        const corresponding = left.flatMap(([lo, hi]): Interval[] =>
          right.flatMap(([a, b]): Interval[] =>
            Math.abs(lo - a) <= tolerance &&
            Math.abs(hi - b) <= tolerance &&
            Math.min(hi, b) - Math.max(lo, a) > tolerance
              ? [[Math.max(lo, a), Math.min(hi, b)]]
              : [],
          ),
        );
        if (corresponding.length) spans.push(corresponding);
      }
      if (!spans.length) continue;
      const boundary = pathEdges([path]);
      for (const [lo, hi] of spans[0]) {
        // Tangents from two directions can terminate at different depths on a
        // curved exit wall. A common mouth and overlapping wall spans locate the cut.
        const matches = spans
          .slice(1)
          .map((other) =>
            other.find(
              ([a, b]) =>
                Math.min(b, hi) > Math.max(a, lo) &&
                (Math.abs(a - lo) <= tolerance || Math.abs(b - hi) <= tolerance),
            ),
          );
        if (matches.every((range) => range !== undefined))
          bores.push({
            boundary,
            depth: [
              Math.min(lo, ...matches.map((r) => r![0])),
              Math.max(hi, ...matches.map((r) => r![1])),
            ],
            direction,
          });
      }
    }
  }
  return bores;
}
