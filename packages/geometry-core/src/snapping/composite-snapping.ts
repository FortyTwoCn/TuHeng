/* 复合捕捉协调特征点、方向、追踪和等长提示。精确几何由候选子模块计算。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import {
  commonTangentCandidates,
  nearestDraftingCandidate,
  type TrackingBase,
} from './drafting-guides';
import { viewAxes } from '../projections';
import { add, scale, dot, cross, distance, sub, unit } from '../vectors';
import { directionalEndpoint } from './snap-curves';
import { extensionIntersections } from './snap-intersections';
import { objectSnapEnabled, type SnapCandidate, type SnapOptions } from './snap-types';
import { coincides, snapRadius, SNAP_DIRECTION_EPSILON } from './snap-tolerances';
import { isPointFeature, segmentSatisfiesGuide } from './snap-ranking';
import { snapCandidateSet } from './snapping';
import {
  acceptsRay,
  bestIntersection,
  onTrack,
  rayFrom,
  retainRays,
  solveSnapConstraints,
  type AlignmentConstraint,
} from './snap-constraints';
import { equalLengthSnaps } from './equal-length-snapping';
import { gridOnDirection, snapGridSpacing } from './snap-grid';

export interface DraftingSnapOptions extends SnapOptions {
  origins?: readonly Vec2[];
  enabled?: boolean;
  ortho?: boolean;
  trackingBases?: readonly TrackingBase[];
  equalLength?: boolean;
  commonTangent?: boolean;
  pairedTangent?: SnapCandidate['pairedTangent'];
  acceptsPoint?: (p: Vec2) => boolean;
  acceptsHoverPoint?: (p: Vec2) => boolean;
}

function pairedTangent(
  doc: GeometryDocument,
  origin: Vec2,
  pointer: Vec2,
  radius: number,
  options: DraftingSnapOptions,
): SnapCandidate | undefined {
  if (!options.pairedTangent || !objectSnapEnabled(options, 'tangent')) return;
  const { sourceId, contact } = options.pairedTangent;
  const gap = distance(pointer, contact);
  if (
    gap > radius ||
    coincides(contact, origin) ||
    options.exclude?.includes(sourceId) ||
    !doc.entities.some((e) => e.id === sourceId && !options.hiddenLayers?.includes(e.layerId))
  )
    return;
  return {
    id: `TANGENT:${sourceId}:paired`,
    kind: 'TANGENT',
    label: '公切点',
    position: contact,
    entityIds: [sourceId],
    distance: gap,
    positionOnly: true,
    anchor: origin,
    guide: { kind: 'tangent', sourceId, origin, contact, direction: unit(sub(contact, origin)) },
  };
}

function mergeFeedback(snap: SnapCandidate, next: SnapCandidate): SnapCandidate {
  const tracks = [...(snap.tracks ?? [])];
  for (const track of next.tracks ?? []) {
    if (
      !tracks.some(
        (t) =>
          coincides(t.point, track.point) &&
          Math.abs(cross(t.direction, track.direction)) < SNAP_DIRECTION_EPSILON,
      )
    )
      tracks.push(track);
  }
  return {
    ...snap,
    guide: snap.guide ?? next.guide,
    anchor: snap.guide ? snap.anchor : (next.anchor ?? snap.anchor),
    equalLength: snap.equalLength ?? next.equalLength,
    tracks: tracks.length ? tracks : undefined,
  };
}

/** CAD 绘图、拖动与夹点共用候选规则。精确特征点优先，其次选满足所有约束的交点。 */
export function solveDraftingSnap(
  doc: GeometryDocument,
  viewId: string,
  pointer: Vec2,
  pixels: number,
  options: DraftingSnapOptions = {},
): { position: Vec2; candidate?: SnapCandidate; hoverFeature?: SnapCandidate } {
  const { origins = [], ortho, previous, acceptsHoverPoint } = options;
  const origin = origins[0];
  const aux = doc.auxiliarySystems?.find((a) => a.newViewId === viewId);
  const axes =
    aux && ortho
      ? Object.values(viewAxes(doc, viewId))
      : [
          { x: 1, y: 0 },
          { x: 0, y: 1 },
        ];
  const delta = origin ? sub(pointer, origin) : pointer;
  const horizontal = Math.abs(dot(delta, axes[0])) >= Math.abs(dot(delta, axes[1]));
  const lock = axes[horizontal ? 0 : 1];
  const position = ortho && origin ? add(origin, scale(lock, dot(delta, lock))) : pointer;
  if (options.enabled === false) return { position };
  const accepts = (p: Vec2) =>
    (!options.acceptsPoint || options.acceptsPoint(p)) &&
    (!ortho || !origin || Math.abs(cross(sub(p, origin), lock)) < SNAP_DIRECTION_EPSILON);
  const radius = snapRadius(pixels, options);
  const settings = {
    ...options,
    lineRelations: true,
    trackedSourceIds: new Set([
      ...(options.trackedSourceIds ?? []),
      ...(options.trackingBases ?? []).flatMap((base) => base.sourceIds ?? []),
    ]),
  };
  // Reuse the same point features whenever the draft query is at the actual pointer.
  const atPointer = position.x === pointer.x && position.y === pointer.y;
  const sets = (origins.length ? origins : [undefined]).map((anchor, i) =>
    snapCandidateSet(
      doc,
      viewId,
      position,
      pixels,
      anchor,
      settings,
      accepts,
      atPointer && i === 0 ? acceptsHoverPoint : undefined,
    ),
  );
  const { ordinary, precise, grid } = sets[0];
  const hoverFeature =
    acceptsHoverPoint && !atPointer
      ? snapCandidateSet(
          doc,
          viewId,
          pointer,
          pixels,
          undefined,
          { ...options, previous: undefined },
          undefined,
          acceptsHoverPoint,
        ).hoverFeature
      : sets[0].hoverFeature;
  const paired = origin ? pairedTangent(doc, origin, position, radius, settings) : undefined;
  const rays = origins.flatMap((anchor, i) =>
    sets[i].directions.flatMap((c) => {
      const ray = rayFrom(anchor, c);
      if (
        ray &&
        (c.kind !== 'AXIS_DIRECTION' ||
          directionalEndpoint(anchor, position, ray.track.direction, pixels, false))
      )
        return [ray];
      return [];
    }),
  );
  if (ortho && origin) {
    const locked = rayFrom(origin, {
      kind: 'AXIS_DIRECTION',
      position,
      entityIds: [],
      distance: 0,
      label: aux ? (horizontal ? '平行于 ' : '垂直于 ') + aux.name : undefined,
    });
    if (locked) rays.push(locked);
  }
  if (paired && origin && options.direction !== false) {
    const ray = rayFrom(origin, paired);
    if (ray) rays.push(ray);
  }
  const active = retainRays(
    rays.filter((ray) => accepts(ray.ray.position)),
    previous,
  );
  const alignments = sets[0].alignments.flatMap((alignment): AlignmentConstraint[] => {
    const track = alignment.tracks?.[0];
    return track && alignment.label && alignment.id
      ? [{ alignment, track, label: alignment.label, id: alignment.id }]
      : [];
  });
  const bases =
    options.trackingBases && (options.direction !== false || ortho)
      ? [...options.trackingBases, ...origins.map((p) => ({ position: p }))]
      : (options.trackingBases ?? []);
  const { candidates, tracking } = solveSnapConstraints(
    doc,
    viewId,
    position,
    radius,
    settings,
    active,
    alignments,
    bases,
    accepts,
  );
  for (const extension of extensionIntersections(doc, viewId, pointer, pixels, settings))
    if (accepts(extension.position))
      candidates.push(
        ordinary.find(
          (snap) => snap.kind === 'INTERSECTION' && coincides(snap.position, extension.position),
        ) ?? extension,
      );
  if (origin && options.equalLength && options.objects !== false)
    candidates.push(
      ...equalLengthSnaps(
        doc,
        viewId,
        position,
        radius,
        settings,
        active.map((r) => ({ track: r.track, snap: r.ray })),
        options.trackingBases ?? [],
        accepts,
      ),
    );
  const directionalGrid = options.grid
    ? gridOnDirection(position, snapGridSpacing(doc, options), tracking, rays, accepts)
    : undefined;
  const discreteGrid = directionalGrid ?? grid;
  const ordinaryFeature = ordinary.find(isPointFeature);
  const trustedRays = active.filter((r) => !r.ray.guide?.implicit);
  const trustedDirection = !!tracking || trustedRays.length > 0;
  const preservesDirection = (snap: SnapCandidate) =>
    trustedRays.some((r) => onTrack(r.track, snap.position) && acceptsRay(r, snap.position));
  const intersection = bestIntersection(
    candidates.filter(
      (snap) =>
        !snap.guide?.implicit ||
        (!discreteGrid && !ordinaryFeature && (!trustedRays.length || preservesDirection(snap))),
    ),
    radius,
    previous,
  );
  // The analytic contact of a common tangent is also the exact root on the second circle.
  const commonContact =
    paired &&
    accepts(paired.position) &&
    (!intersection ||
      coincides(intersection.position, paired.position) ||
      (intersection.guide?.kind === 'tangent' &&
        intersection.entityIds.includes(paired.entityIds[0])));
  const ordinarySnap = ordinary.find(
    (snap) => !snap.guide?.implicit || (!ordinaryFeature && !trustedDirection && !discreteGrid),
  );
  const exactObject = ordinary.find(
    (snap) => isPointFeature(snap) || snap.kind === 'FOOT' || snap.kind === 'TANGENT',
  );
  const weak = (c?: SnapCandidate) =>
    !c || c.kind === 'AXIS_DIRECTION' || c.kind === 'AXIS' || c.kind === 'GRID';
  let candidate: SnapCandidate | undefined =
    precise ??
    (commonContact
      ? paired
      : (intersection ?? (discreteGrid ? (exactObject ?? discreteGrid) : ordinarySnap)));
  if (options.commonTangent && (weak(candidate) || candidate?.kind === 'FOOT'))
    candidate = commonTangentCandidates(doc, viewId, position, radius, settings)[0] ?? candidate;
  if (weak(candidate) && candidate?.kind !== 'GRID')
    candidate =
      tracking ??
      nearestDraftingCandidate(doc, viewId, position, radius, settings, accepts) ??
      candidate;
  if (!candidate && aux && ortho && origin)
    candidate = rays.find((r) => r.ray.kind === 'AXIS_DIRECTION' && r.ray.label)?.ray;
  if (candidate) {
    for (const match of candidates)
      if (match !== candidate && coincides(match.position, candidate.position))
        candidate = mergeFeedback(candidate, match);
    if (tracking && tracking !== candidate && coincides(tracking.position, candidate.position))
      candidate = mergeFeedback(candidate, tracking);
    const { position } = candidate;
    const ray = active.find(
      (r) =>
        (!r.ray.guide?.implicit ||
          candidate?.guide?.sourceId === r.ray.guide.sourceId ||
          candidate?.composite === 'extension') &&
        onTrack(r.track, position) &&
        acceptsRay(r, position),
    );
    if (ray)
      candidate = mergeFeedback(candidate, {
        ...ray.ray,
        anchor: ray.track.point,
        tracks: isPointFeature(candidate) ? [ray.track] : undefined,
      });
    const axisLabel =
      aux &&
      rays.find(
        (r) =>
          r.ray.kind === 'AXIS_DIRECTION' && onTrack(r.track, position) && acceptsRay(r, position),
      )?.ray.label;
    if (axisLabel && !candidate.label?.includes(axisLabel))
      candidate = { ...candidate, label: [candidate.label, axisLabel].filter(Boolean).join(' · ') };
    const guide = candidate.guide;
    if (guide && !candidate.anchor) {
      const anchor = origins.find((p) => segmentSatisfiesGuide(p, position, guide));
      candidate = { ...candidate, anchor };
    }
  }
  return { position: candidate?.position ?? position, candidate, hoverFeature };
}

export function trackingCandidate(
  doc: GeometryDocument,
  viewId: string,
  pointer: Vec2,
  bases: readonly TrackingBase[],
  radius: number,
  options: SnapOptions,
  accepts: (p: Vec2) => boolean = () => true,
) {
  const { candidates, tracking } = solveSnapConstraints(
    doc,
    viewId,
    pointer,
    radius,
    options,
    [],
    [],
    bases,
    accepts,
  );
  const hit = bestIntersection(candidates, radius, options.previous);
  if (hit?.tracks) return { ...hit, tracks: hit.tracks, intersection: true };
  if (tracking?.tracks) return { ...tracking, tracks: tracking.tracks, intersection: false };
}
