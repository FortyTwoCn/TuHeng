import type { Vec2 } from '@tuheng/contracts';
import type { SnapCandidate } from '@tuheng/geometry-core';

const markerPaths: Record<SnapCandidate['kind'], string> = {
  ENDPOINT: 'M-4 -4H4V4H-4Z',
  COINCIDENT: 'M-4 -4H4V4H-4Z',
  MIDPOINT: 'M0 -5L5 4H-5Z',
  INTERSECTION: 'M-4 -4L4 4M4 -4L-4 4',
  CENTER: 'M-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
  ORIGIN: 'M-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
  PERPENDICULAR: 'M0 -5V4M-5 4H5',
  FOOT: 'M0 -5V4M-5 4H5',
  TANGENT: 'M-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M-5 -3H5',
  QUADRANT: 'M0 -5L5 0L0 5L-5 0Z',
  GRID: 'M-4 0H4M0 -4V4',
  NEAREST: 'M-4 -4H4L-4 4H4Z',
  TRACKING: 'M-4 0H4M0 -2V2',
  AXIS_DIRECTION: 'M-4 0H4M0 -2V2',
  PARALLEL: 'M-4 2L0 -2M0 2L4 -2',
  POINT_ON_LINE: 'M-4 0H4M0 -2V2',
  POINT_ON_REFERENCE: 'M-4 0H4M0 -2V2',
  AXIS: 'M-4 0H4M0 -2V2',
  PROJECTION_ALIGNMENT: 'M-4 0H4M0 -2V2',
};

export function SnapMarker({
  candidate,
  at,
  scale,
}: {
  candidate: SnapCandidate;
  at: Vec2;
  scale: number;
}) {
  const kind = candidate.composite ? 'INTERSECTION' : candidate.kind;
  return (
    <path
      data-transient="snap-target"
      data-snap-kind={kind}
      aria-hidden="true"
      pointerEvents="none"
      transform={`translate(${at.x} ${-at.y}) scale(${1 / scale})`}
      d={markerPaths[kind]}
      fill="none"
      stroke="var(--cad-accent)"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
