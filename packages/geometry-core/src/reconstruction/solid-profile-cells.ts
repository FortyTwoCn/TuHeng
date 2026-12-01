/* Corresponding bounded faces constrain how far a projected profile can extend.
 * This supplies a candidate occupancy for intersecting cylindrical features.
 * The candidate still has to reproduce the ink in all three views. */
import type { AuditedDrawingView } from '../audit/audit-view';
import {
  containsContourPoint,
  pathEdges,
  subdividePlanarEdges,
  type PlanarFace,
} from '../audit/drawing-contours';
import { cellBoundaryPanels } from './solid-cell-boundary';
import { project2, viewAxes3 } from './solid-cell-geometry';
import { partitionSolid } from './solid-cell-partition';
import { cylindricalCuts, makePlan, type Interval } from './solid-section';
import { meshSolidPanels } from './solid-mesh';

function boundedFace(face: PlanarFace) {
  const xs = face.edges.map((e) => e.from.x),
    ys = face.edges.map((e) => e.from.y);
  return {
    ...face,
    bounds: [
      [Math.min(...xs), Math.max(...xs)],
      [Math.min(...ys), Math.max(...ys)],
    ] as [Interval, Interval],
  };
}

export function profileCandidates(views: AuditedDrawingView[], tolerance: number) {
  const plans = views.map(makePlan);
  const bores = cylindricalCuts(plans, tolerance);
  const profiles = plans.map((plan) => ({
    plan,
    axes: viewAxes3[plan.direction],
    faces: subdividePlanarEdges(pathEdges(plan.view.boundary)).faces.map(boundedFace),
  }));
  const candidates = profiles.filter(({ plan }) =>
    plan.view.boundary.some(
      (p) => p.entity.kind === 'arc' || p.entity.kind === 'circle' || p.entity.kind === 'ellipse',
    ),
  );
  return candidates.map((primary) => () => {
    const depth = primary.axes[2];
    const regions = primary.faces.map((face) => {
      let low = -Infinity,
        high = Infinity;
      for (const other of profiles) {
        if (primary === other) continue;
        const component = other.axes[0] === depth ? 1 : 0;
        const own = primary.axes[0] === other.axes[component] ? 0 : 1;
        const [lo, hi] = face.bounds[own];
        const same = other.faces.filter(
          (f) =>
            Math.abs(f.bounds[component][0] - lo) <= tolerance &&
            Math.abs(f.bounds[component][1] - hi) <= tolerance,
        );
        if (!same.length) continue;
        low = Math.max(low, Math.min(...same.map((f) => f.bounds[1 - component][0])));
        high = Math.min(high, Math.max(...same.map((f) => f.bounds[1 - component][1])));
      }
      return { face, low, high };
    });
    const generating = profiles.map(({ plan }) => {
      const view = plan.view;
      const outlines = view.contours.filter(
        (c) =>
          !view.contours.some(
            (other) => other.area > c.area && containsContourPoint(other.edges, c.edges[0].from),
          ),
      );
      const ids = new Set(
        [
          ...outlines.flatMap((c) => c.edges),
          ...bores.filter((b) => b.direction === plan.direction).flatMap((b) => b.boundary),
        ].map((e) => e.entityId),
      );
      return {
        ...view,
        contours: outlines,
        hidden: [],
        boundary:
          plan === primary.plan ? view.boundary : view.boundary.filter((p) => ids.has(p.entity.id)),
      };
    });
    const partition = partitionSolid(generating, tolerance, bores, {
      axis: depth,
      values: regions.flatMap(({ low, high }) => [low, high]).filter(Number.isFinite),
    });
    const occupied = Int8Array.from(partition.cells, (cell) => {
      const point = project2(cell.sample, primary.plan.direction);
      const region = regions.find((r) => containsContourPoint(r.face.edges, point));
      return region && cell.sample[depth] >= region.low && cell.sample[depth] <= region.high
        ? 1
        : -1;
    });
    const mesh = meshSolidPanels(cellBoundaryPanels(partition, occupied));
    return {
      mesh,
      cells: partition.cells.length,
      boxes: partition.boxes,
      cylindricalCuts: bores.length,
    };
  });
}
