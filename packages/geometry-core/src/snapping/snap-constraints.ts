/* 约束先按实际视图坐标生成射线，再与其他追踪线或边界求交。命中还须满足原始方向、可见性和参数范围。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { trackingGuides, type TrackingBase } from './drafting-guides';
import { add, cross, distance, dot, scale, sub, unit } from '../vectors';
import { shapeIntersections } from '../primitives/boundary-intersections';
import { type BoundaryShape } from '../primitives/parametric-geometry';
import { referenceKey } from '../references';
import { nearbyEntries, type IndexEntry } from './snap-index';
import { segmentSatisfiesGuide } from './snap-ranking';
import {
  objectSnapEnabled,
  type SnapCandidate,
  type SnapOptions,
  type SnapTrack,
} from './snap-types';
import {
  coincides,
  SNAP_DIRECTION_EPSILON,
  SNAP_POSITION_EPSILON,
  SNAP_RETENTION_BONUS,
  withinSnapRay,
} from './snap-tolerances';

type Constraint = {
  track: SnapTrack;
  id: string;
  label: string;
};
export type DirectionConstraint = Constraint & { ray: SnapCandidate };
export type AlignmentConstraint = Constraint & { alignment: SnapCandidate };

export const onTrack = ({ point, direction }: SnapTrack, p: Vec2) =>
  Math.abs(cross(sub(p, point), direction)) < SNAP_DIRECTION_EPSILON;
const lineOf = ({ point, direction }: SnapTrack): BoundaryShape => ({
  kind: 'line',
  line: { a: point, d: direction, finite: false },
});
export const acceptsRay = (constraint: Constraint | DirectionConstraint, p: Vec2) =>
  !('ray' in constraint) ||
  (dot(sub(p, constraint.track.point), constraint.track.direction) > SNAP_POSITION_EPSILON &&
    (!constraint.ray.guide ||
      segmentSatisfiesGuide(constraint.track.point, p, constraint.ray.guide)));

export function rayFrom(point: Vec2, snap: SnapCandidate): DirectionConstraint | undefined {
  if (coincides(snap.position, point)) return;
  const normalized = unit(sub(snap.position, point));
  const direction =
    Math.abs(normalized.y) < SNAP_DIRECTION_EPSILON
      ? { x: Math.sign(normalized.x), y: 0 }
      : Math.abs(normalized.x) < SNAP_DIRECTION_EPSILON
        ? { x: 0, y: Math.sign(normalized.y) }
        : normalized;
  const label =
    snap.label && snap.kind === 'AXIS_DIRECTION'
      ? snap.label
      : snap.guide
        ? { parallel: '平行', perpendicular: '垂直', tangent: '相切' }[snap.guide.kind]
        : Math.abs(direction.y) < SNAP_DIRECTION_EPSILON
          ? '水平'
          : Math.abs(direction.x) < SNAP_DIRECTION_EPSILON
            ? '竖直'
            : '轴向';
  return {
    track: { point, direction },
    ray: snap,
    label,
    id: `${snap.id ?? snap.kind}:${point.x},${point.y}:${label}`,
  };
}

export function retainRays(rays: DirectionConstraint[], previous?: SnapCandidate) {
  const unique = new Map<string, DirectionConstraint>();
  for (const ray of rays) {
    const { point, direction } = ray.track;
    const key = `${point.x},${point.y}:${Math.atan2(direction.y, direction.x).toFixed(8)}`;
    const current = unique.get(key);
    if (
      !current ||
      (current.ray.guide?.implicit && !ray.ray.guide?.implicit) ||
      (ray.ray.guide &&
        (!ray.ray.guide.implicit || current.ray.guide?.implicit) &&
        (!current.ray.guide || ray.ray.guide.sourceId === previous?.guide?.sourceId))
    )
      unique.set(key, ray);
  }
  return [...unique.values()];
}
export function solveSnapConstraints(
  doc: GeometryDocument,
  viewId: string,
  pointer: Vec2,
  radius: number,
  options: SnapOptions,
  rays: readonly DirectionConstraint[],
  alignments: readonly AlignmentConstraint[],
  bases: readonly TrackingBase[],
  accepts: (p: Vec2) => boolean,
) {
  const { anchors, guides } = trackingGuides(doc, viewId, bases);
  const retained = guides
    .filter((g) => Math.abs(cross(sub(pointer, g.point), g.direction)) <= radius)
    .map((track): Constraint => ({
      track,
      label: track.label,
      id: `track:${track.point.x},${track.point.y}:${track.direction.x},${track.direction.y}`,
    }));
  type DraftingConstraint = DirectionConstraint | AlignmentConstraint | Constraint;
  const secondary = [...alignments, ...retained];
  const constraints: DraftingConstraint[] = [...rays, ...secondary];
  const candidates: SnapCandidate[] = [];
  const targets = constraints.length ? nearbyEntries(doc, viewId, pointer, radius, options) : [];
  function offer(
    a: DraftingConstraint,
    p: Vec2,
    id: string,
    b?: DraftingConstraint,
    target?: IndexEntry,
  ) {
    const gap = distance(p, pointer);
    const ray = 'ray' in a ? a : b && 'ray' in b ? b : undefined;
    const alignment =
      'alignment' in a ? a.alignment : b && 'alignment' in b ? b.alignment : undefined;
    if (
      gap > radius ||
      !accepts(p) ||
      !acceptsRay(a, p) ||
      (b && !acceptsRay(b, p)) ||
      (!ray && !alignment && anchors.some((q) => coincides(q, p)))
    )
      return;
    const directionSources =
      'ray' in a && b && 'ray' in b
        ? [...new Set([...a.ray.entityIds, ...b.ray.entityIds])]
        : undefined;
    candidates.push({
      id,
      kind: alignment && !target ? 'PROJECTION_ALIGNMENT' : 'TRACKING',
      composite: 'constraints',
      distance: gap,
      position: p,
      label: target
        ? ray || alignment
          ? `${a.label} ∩ ${target.name}`
          : target.entity
            ? '追踪交点'
            : `追踪交点 · ${target.name}`
        : b && (alignment || directionSources)
          ? `${a.label} ∩ ${b.label}`
          : '追踪交点',
      guide: ray?.ray.guide,
      anchor: ray?.track.point,
      entityIds: target?.entity
        ? [target.entity.id]
        : alignment && b && 'alignment' in b
          ? [...new Set([...alignment.entityIds, ...b.alignment.entityIds])]
          : (alignment?.entityIds ?? directionSources ?? []),
      reference: target?.ref,
      positionOnly: !target && !alignment,
      tracks: b ? [b.track, a.track] : [a.track],
    });
  }
  for (const [i, a] of constraints.entries()) {
    const line = lineOf(a.track);
    const pairs =
      'ray' in a && rays[0].track.point === rays.at(-1)?.track.point
        ? secondary
        : constraints.slice(i + 1);
    for (const b of pairs) {
      if ('ray' in a && 'ray' in b && coincides(a.track.point, b.track.point)) continue;
      const [hit] = shapeIntersections(line, lineOf(b.track));
      if (hit) offer(a, hit.position, `${a.id}&${b.id}`, b);
    }
    for (const target of targets) {
      if (
        target.entity &&
        !('ray' in a) &&
        !('alignment' in a) &&
        !objectSnapEnabled(options, 'intersection')
      )
        continue;
      if (target.entity && 'ray' in a && a.ray.guide?.sourceId === target.entity.id) continue;
      for (const [index, hit] of shapeIntersections(line, target.shape).entries())
        if (withinSnapRay(target.ray, hit.b))
          offer(a, hit.position, `${a.id}&${referenceKey(target.ref)}:${index}`, undefined, target);
    }
  }
  const tracking = retained
    .flatMap(({ track, label }): SnapCandidate[] => {
      const p = add(
        track.point,
        scale(track.direction, dot(sub(pointer, track.point), track.direction)),
      );
      return accepts(p)
        ? [
            {
              kind: 'TRACKING',
              position: p,
              positionOnly: true,
              tracks: [track],
              distance: distance(p, pointer),
              entityIds: [],
              label,
            },
          ]
        : [];
    })
    .sort((a, b) => a.distance - b.distance)[0];
  return { candidates, tracking };
}

export function bestIntersection(
  candidates: SnapCandidate[],
  radius: number,
  previous?: SnapCandidate,
) {
  const score = (snap: SnapCandidate) =>
    snap.distance / radius -
    (snap.id && snap.id === previous?.id ? SNAP_RETENTION_BONUS : 0) +
    (snap.guide?.implicit ? 0.4 : 0) -
    (snap.equalLength ? 0.12 : 0) -
    (snap.guide && !snap.guide.implicit ? 0.06 : 0);
  return candidates.sort(
    (a, b) =>
      score(a) - score(b) ||
      Number(b.composite === 'extension') - Number(a.composite === 'extension') ||
      (a.id ?? '').localeCompare(b.id ?? ''),
  )[0];
}
