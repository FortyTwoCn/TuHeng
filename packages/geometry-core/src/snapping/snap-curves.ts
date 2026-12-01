/* 圆锥曲线与样条共享参数域的候选点。切点保留来源、接触点和方向供复合求交。 */
import type { Vec2 } from '@tuheng/contracts';
import { add, cross, distance, dot, length, scale, sub, unit } from '../vectors';
import {
  atPiece,
  stationaryPoints,
  conicPoint,
  conicParameter,
  curvedMidpoint,
} from '../primitives/parametric-geometry';
import type { IndexEntry } from './snap-index';
import {
  objectSnapEnabled,
  type SnapCandidate,
  type SnapGuide,
  type SnapOptions,
} from './snap-types';
import {
  SNAP_DIRECTION_EPSILON,
  SNAP_POSITION_EPSILON,
  SNAP_RETENTION_RADIUS,
} from './snap-tolerances';

export function curvedSnapPositions(
  entry: IndexEntry,
  p: Vec2,
  origin: Vec2 | undefined,
  options: SnapOptions,
) {
  const s = entry.shape,
    res: { position: Vec2; kind: SnapCandidate['kind']; label: string; guide?: SnapGuide }[] = [];
  if (s.kind !== 'parametric') return res;
  const push = (position: Vec2, kind: SnapCandidate['kind'], label: string, guide?: SnapGuide) =>
    res.push({ position, kind, label: label + ' · ' + entry.name, guide });
  const c = s.conic;
  if (c) {
    if (objectSnapEnabled(options, 'center')) push(c.center, 'CENTER', '中心');
    if (objectSnapEnabled(options, 'quadrant'))
      for (const theta of [0, 90, 180, 270]) {
        const q = conicPoint({ ...c, start: theta, sweep: 360 }, 0);
        if (conicParameter(c, q) <= 1 + 1e-8) push(q, 'QUADRANT', '象限点');
      }
  }
  const first = s.pieces[0];
  const last = s.pieces.at(-1);
  if (!s.closed && first && last && objectSnapEnabled(options, 'endpoint')) {
    push(atPiece(first, first.lo), 'ENDPOINT', '端点');
    push(atPiece(last, last.hi), 'ENDPOINT', '端点');
  }
  if (objectSnapEnabled(options, 'midpoint') && !s.closed) {
    entry.midpoint ??= curvedMidpoint(s);
    push(entry.midpoint, 'MIDPOINT', '弧长中点');
  }
  if (objectSnapEnabled(options, 'perpendicular'))
    for (const q of stationaryPoints(s, origin ?? p, 'normal')) {
      const normal = sub(q.position, origin ?? p);
      if (options.lineRelations && origin && length(normal) <= SNAP_POSITION_EPSILON) continue;
      const guide =
        options.lineRelations && origin && entry.entity
          ? {
              kind: 'perpendicular' as const,
              sourceId: entry.entity.id,
              origin: q.position,
              contact: q.position,
              direction: unit({ x: -normal.y, y: normal.x }),
            }
          : undefined;
      push(q.position, 'FOOT', '垂足', guide);
    }
  if (origin && objectSnapEnabled(options, 'tangent')) {
    // The derivative root at an on-circle origin is a double root. It belongs
    // to the departing tangent, handled below, not a second nearby contact.
    if (
      c &&
      (entry.entity?.kind === 'circle' || entry.entity?.kind === 'arc') &&
      distance(origin, c.center) <= c.a + 1e-9
    )
      return res;
    for (const q of stationaryPoints(s, origin, 'tangent')) {
      const v = sub(q.position, origin);
      if (length(v) <= SNAP_POSITION_EPSILON) continue;
      const guide =
        options.lineRelations && entry.entity
          ? {
              kind: 'tangent' as const,
              sourceId: entry.entity.id,
              origin: q.position,
              contact: q.position,
              direction: unit(v),
            }
          : undefined;
      push(q.position, 'TANGENT', '切点', guide);
    }
  }
  return res;
}

/** Require a meaningful drag direction as well as the caller's pixel-distance
 * snap threshold. Otherwise any tiny stroke could agree with every direction. */
export function directionalEndpoint(
  anchor: Vec2,
  pointer: Vec2,
  direction: Vec2,
  pixelsPerMm: number,
  retained: boolean,
  toleranceDegrees = 5,
) {
  const v = sub(pointer, anchor),
    size = length(v);
  if (size * pixelsPerMm < 5 || size < SNAP_DIRECTION_EPSILON) return;
  const tolerance = ((retained ? SNAP_RETENTION_RADIUS : 1) * toleranceDegrees * Math.PI) / 180;
  if (Math.abs(cross(v, direction)) > size * Math.sin(tolerance)) return;
  return add(anchor, scale(direction, dot(v, direction)));
}

/** Return only circles/arcs whose actual displayed circumference contains the
 * previously accepted point. The tolerance is a numerical tolerance in mm. */
export function tangentAtCircleOrigin(entry: IndexEntry, anchor: Vec2): SnapGuide | undefined {
  const entity = entry.entity;
  if (
    !entity ||
    (entity.kind !== 'circle' && entity.kind !== 'arc') ||
    entry.shape.kind !== 'parametric'
  )
    return;
  const c = entry.shape.conic;
  if (!c) return;
  const radial = sub(anchor, c.center);
  if (
    Math.abs(length(radial) - c.a) > SNAP_DIRECTION_EPSILON ||
    conicParameter(c, anchor) > 1 + 1e-9
  )
    return;
  return {
    kind: 'tangent',
    sourceId: entity.id,
    origin: anchor,
    contact: anchor,
    direction: unit({ x: -radial.y, y: radial.x }),
  };
}
