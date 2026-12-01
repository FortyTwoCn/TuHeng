import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, distance, dot, scale, sub } from '../vectors';
import { acceptsRay, type DirectionConstraint } from './snap-constraints';
import { SNAP_DIRECTION_EPSILON } from './snap-tolerances';
import type { SnapCandidate, SnapOptions } from './snap-types';

export function snapGridSpacing(doc: GeometryDocument, { gridSpacing }: SnapOptions) {
  return gridSpacing !== undefined && gridSpacing >= 0.1 && gridSpacing <= 100
    ? gridSpacing
    : doc.settings.grid;
}

export const gridCoordinate = (value: number, spacing: number) =>
  Math.round(value / spacing) * spacing || 0;

export function gridOnDirection(
  pointer: Vec2,
  spacing: number,
  tracking: SnapCandidate | undefined,
  rays: readonly DirectionConstraint[],
  accepts: (position: Vec2) => boolean,
) {
  const directions = [
    ...(tracking?.tracks?.[0]
      ? [{ track: tracking.tracks[0], label: tracking.label, ray: undefined }]
      : []),
    ...rays
      .filter(({ ray }) => ray.kind === 'AXIS_DIRECTION')
      .map((ray) => ({ track: ray.track, label: ray.label, ray })),
  ];
  let best: SnapCandidate | undefined;
  let closest = Infinity;
  for (const { track, label, ray } of directions) {
    const { point, direction } = track;
    const horizontal = Math.abs(direction.y) < SNAP_DIRECTION_EPSILON;
    if (!horizontal && Math.abs(direction.x) >= SNAP_DIRECTION_EPSILON) continue;
    const projected = add(point, scale(direction, dot(sub(pointer, point), direction)));
    const position = horizontal
      ? { x: gridCoordinate(projected.x, spacing), y: point.y }
      : { x: point.x, y: gridCoordinate(projected.y, spacing) };
    const gap = distance(pointer, projected);
    if (gap >= closest || !accepts(position) || (ray && !acceptsRay(ray, position))) continue;
    closest = gap;
    best = {
      kind: 'GRID',
      label: label ? `网格 · ${label}` : '网格',
      position,
      distance: distance(pointer, position),
      entityIds: [],
      tracks: [track],
      positionOnly: true,
    };
  }
  return best;
}
