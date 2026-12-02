import type { Vec2 } from '@tuheng/contracts';
import type { ContourPath } from '../audit/contour-sampling';
import { add, distance, scale, sub } from '../vectors';
import { distanceToPath } from '../primitives/line-geometry';
import type { ReconstructedSolid3D } from './solid-reconstruction';

export type SurfaceLinkedSpan = {
  viewId: string;
  entityId: string;
  points: Vec2[];
  fullEntity: boolean;
  /** Normalized CAD path length. A closed subchain crossing its seam has t1 < t0. */
  t0: number;
  t1: number;
  /** Distance in mm from the CAD start, for continuous dash placement. */
  startLength: number;
};

export type Interval = { lo: number; hi: number };
export function measureInk({ entity, points, sourcePoints = points }: ContourPath) {
  const offsets = [0];
  for (let i = 1; i < sourcePoints.length; i++)
    offsets.push(offsets[i - 1] + distance(sourcePoints[i - 1], sourcePoints[i]));
  return { entity, points: sourcePoints, offsets, length: offsets.at(-1)! };
}
export type MeasuredInk = ReturnType<typeof measureInk>;

function pathSlice(path: MeasuredInk, lo: number, hi: number) {
  const { points, offsets } = path;
  const result: Vec2[] = [];
  for (let i = 1; i < points.length && offsets[i - 1] < hi; i++) {
    const start = offsets[i - 1],
      end = offsets[i];
    if (end <= lo || end <= start) continue;
    const at = (s: number) =>
      add(points[i - 1], scale(sub(points[i], points[i - 1]), (s - start) / (end - start)));
    if (!result.length) result.push(lo <= start ? points[i - 1] : at(lo));
    result.push(hi >= end ? points[i] : at(hi));
  }
  return path.entity.kind === 'segment' ? [result[0], result.at(-1)!] : result;
}

export function mergeSurfaceInk(
  path: MeasuredInk,
  matches: Interval[],
  viewId: string,
  toLocal: (p: Vec2) => Vec2,
  tolerance: number,
): SurfaceLinkedSpan[] {
  if (!matches.length || !path.length) return [];
  const union: Interval[] = [];
  for (const { lo, hi } of matches.sort((a, b) => a.lo - b.lo)) {
    const last = union.at(-1);
    if (last && lo <= last.hi) last.hi = Math.max(last.hi, hi);
    else union.push({ lo, hi });
  }
  const covered = union.reduce((length, { lo, hi }) => length + hi - lo, 0);
  const fullEntity = path.length - covered <= tolerance;
  const span = (lo: number, hi: number, points: Vec2[]): SurfaceLinkedSpan => ({
    viewId,
    entityId: path.entity.id,
    points: points.map(toLocal),
    fullEntity,
    t0: lo / path.length,
    t1: hi / path.length,
    startLength: lo,
  });
  if (fullEntity) return [span(0, path.length, pathSlice(path, 0, path.length))];

  // Limit the total length bridged. Many small gaps must not fill an entire contour.
  let budget = tolerance;
  const runs: Interval[] = [];
  for (const interval of union) {
    const last = runs.at(-1);
    if (last && interval.lo - last.hi <= budget) {
      budget -= interval.lo - last.hi;
      last.hi = interval.hi;
    } else runs.push(interval);
  }
  const first = runs[0],
    last = runs.at(-1)!;
  if (
    runs.length > 1 &&
    first.lo + (path.length - last.hi) <= budget &&
    distance(path.points[0], path.points.at(-1)!) < 1e-8
  ) {
    const wrapped = span(last.lo, first.hi, [
      ...pathSlice(path, last.lo, path.length),
      ...pathSlice(path, 0, first.hi).slice(1),
    ]);
    return [
      ...runs.slice(1, -1).map(({ lo, hi }) => span(lo, hi, pathSlice(path, lo, hi))),
      wrapped,
    ];
  }
  return runs.map(({ lo, hi }) => span(lo, hi, pathSlice(path, lo, hi)));
}

export function surfacesAtEntityPoint(
  solid: ReconstructedSolid3D,
  entityId: string,
  viewId: string,
  localPoint: Vec2,
  tolerance: number,
) {
  const owners = solid.entityToSurfaceIds[entityId] ?? [];
  const node = solid.linkedPointPositions[entityId];
  if (node)
    return node.viewId === viewId && distance(node.position, localPoint) <= tolerance ? owners : [];
  return owners.filter((id) =>
    solid.surfaces[id].linkedSpansByView[viewId]?.some(
      (span) => span.entityId === entityId && distanceToPath(localPoint, span.points) <= tolerance,
    ),
  );
}
