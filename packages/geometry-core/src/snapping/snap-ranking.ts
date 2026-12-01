/* 保留方向约束给复合求解，随后按屏幕距离和特征优先级为重合落点去重。 */
import type { Vec2 } from '@tuheng/contracts';
import { cross, distance, dot, length, scale, sub } from '../vectors';
import {
  coincides,
  SNAP_DIRECTION_EPSILON,
  SNAP_POSITION_EPSILON,
  SNAP_RETENTION_BONUS,
} from './snap-tolerances';
import type { SnapCandidate, SnapGuide, SnapOptions } from './snap-types';

const pointFeatureOrder: Partial<Record<SnapCandidate['kind'], number>> = {
  COINCIDENT: 0,
  ENDPOINT: 1,
  ORIGIN: 2,
  INTERSECTION: 3,
  CENTER: 4,
  MIDPOINT: 5,
  QUADRANT: 6,
  GRID: 7,
};

export const isPointFeature = (candidate: SnapCandidate) =>
  candidate.composite !== 'extension' &&
  candidate.kind !== 'GRID' &&
  pointFeatureOrder[candidate.kind] !== undefined;

export function segmentSatisfiesGuide(start: Vec2, end: Vec2, g: SnapGuide): boolean {
  const v = sub(end, start),
    size = length(v);
  if (size <= SNAP_POSITION_EPSILON) return false;
  const direction = scale(v, 1 / size);
  if (g.kind === 'perpendicular')
    return Math.abs(dot(direction, g.direction)) <= SNAP_DIRECTION_EPSILON;
  if (Math.abs(cross(direction, g.direction)) > SNAP_DIRECTION_EPSILON) return false;
  if (g.kind === 'parallel') return true;
  const fromStart = sub(g.contact, start);
  const along = dot(fromStart, direction);
  return (
    Math.abs(cross(fromStart, g.direction)) <= SNAP_POSITION_EPSILON &&
    along >= -SNAP_POSITION_EPSILON &&
    along <= size + SNAP_POSITION_EPSILON
  );
}

function acceptsGuide(start: Vec2, end: Vec2, candidate: SnapCandidate): boolean {
  return (
    !!candidate.guide &&
    segmentSatisfiesGuide(start, end, candidate.guide) &&
    (candidate.kind !== 'FOOT' || distance(end, candidate.guide.contact) <= SNAP_POSITION_EPSILON)
  );
}

export function rankSnapCandidates(
  candidates: SnapCandidate[],
  origin: Vec2 | undefined,
  cssPixelsPerMm: number,
  threshold: number,
  options: SnapOptions,
  accepts: (p: Vec2) => boolean,
  acceptsHoverPoint?: (p: Vec2) => boolean,
) {
  const previous = options.previous;
  // Recompute candidates at the current pointer. Never reuse a stale foot on a continuous axis.
  const priority = (c: SnapCandidate) =>
    c.kind === 'COINCIDENT' || c.kind === 'ENDPOINT' || c.kind === 'CENTER'
      ? 0
      : c.kind === 'ORIGIN'
        ? 0.05
        : c.kind === 'INTERSECTION'
          ? 0.2
          : c.kind === 'MIDPOINT' ||
              c.kind === 'QUADRANT' ||
              c.kind === 'TANGENT' ||
              (c.kind === 'FOOT' && !!c.guide)
            ? 0.4
            : c.kind === 'GRID'
              ? 1.4
              : c.kind === 'AXIS_DIRECTION'
                ? 1.6
                : 0.65;
  const featureRadius = Math.min(4 / cssPixelsPerMm, threshold * 0.4);
  const score = (candidate: SnapCandidate) => {
    const rank = priority(candidate);
    // Release a tracked line near a vertex, origin or intersection. Distances use CSS pixels.
    const preciseFeature = rank <= 0.2 && candidate.distance <= featureRadius;
    const trackingBonus = previous?.id === candidate.id ? SNAP_RETENTION_BONUS : 0;
    return (
      candidate.distance / threshold +
      rank * 0.4 +
      (candidate.guide?.implicit ? 0.4 : 0) -
      trackingBonus -
      (preciseFeature ? 0.35 : 0)
    );
  };
  // Equal directions may arise from several parallel edges. Prefer the
  // reference nearest the start, while retaining the tracked candidate above.
  const referenceDistance = (c: SnapCandidate) =>
    origin && c.guide ? distance(origin, c.guide.contact) : Infinity;
  const sorted = candidates.sort(
    (a, b) =>
      score(a) - score(b) ||
      (a.guide && b.guide
        ? referenceDistance(a) - referenceDistance(b) ||
          a.guide.sourceId.localeCompare(b.guide.sourceId)
        : 0),
  );
  const result: SnapCandidate[] = [];
  const alignments = sorted.filter((c) => c.kind === 'PROJECTION_ALIGNMENT');
  const guides = origin && options.lineRelations ? sorted.filter((c) => c.guide) : [];
  const directions = origin
    ? sorted.filter(
        (c) =>
          c.kind === 'AXIS_DIRECTION' ||
          (options.direction !== false && c.guide && c.kind !== 'FOOT'),
      )
    : [];
  const features = guides.length
    ? sorted
        .filter((c) => pointFeatureOrder[c.kind] !== undefined)
        .sort(
          (a, b) =>
            (pointFeatureOrder[a.kind] ?? Infinity) - (pointFeatureOrder[b.kind] ?? Infinity),
        )
    : [];
  for (const candidate of sorted) {
    if (
      !accepts(candidate.position) ||
      result.some((other) => coincides(other.position, candidate.position))
    )
      continue;
    // Keep the node/reference and its exact coordinates. A visual relation is
    // valid only if the segment to that unchanged feature actually satisfies it.
    const feature = features.find((f) => coincides(f.position, candidate.position));
    const guide =
      feature && origin
        ? guides.find((c) => acceptsGuide(origin, feature.position, c))?.guide
        : undefined;
    const winner = feature && (candidate.guide || guide) ? feature : candidate;
    result.push(guide ? { ...winner, guide } : winner);
    if (result.length === 8) break;
  }
  const precise = sorted.find(
    (c) => accepts(c.position) && c.distance <= featureRadius && isPointFeature(c),
  );
  const hoverFeature =
    acceptsHoverPoint &&
    sorted.find(
      (c) => c.distance <= threshold && isPointFeature(c) && acceptsHoverPoint(c.position),
    );
  const grid = sorted.find((c) => c.kind === 'GRID' && accepts(c.position));
  return { ordinary: result, precise, directions, alignments, hoverFeature, grid };
}
