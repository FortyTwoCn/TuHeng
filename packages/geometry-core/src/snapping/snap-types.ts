import type { GeometryTargetRef, Vec2 } from '@tuheng/contracts';

export type ObjectSnapType =
  | 'endpoint'
  | 'midpoint'
  | 'center'
  | 'intersection'
  | 'perpendicular'
  | 'tangent'
  | 'quadrant'
  | 'nearest';
export const objectSnapEnabled = (options: SnapOptions, type: ObjectSnapType) =>
  options.objects !== false && (!options.objectTypes || options.objectTypes.includes(type));

export interface SnapGuide {
  kind: 'parallel' | 'perpendicular' | 'tangent';
  sourceId: string;
  origin: Vec2;
  contact: Vec2;
  direction: Vec2;
  /** A direction without a shared start point. */
  implicit?: boolean;
}
export type SnapTrack = { point: Vec2; direction: Vec2 };
export interface SnapCandidate {
  positionOnly?: boolean;
  tracks?: SnapTrack[];
  composite?: 'constraints' | 'extension';
  anchor?: Vec2;
  id?: string;
  label?: string;
  reference?: GeometryTargetRef;
  references?: GeometryTargetRef[];
  position: Vec2;
  entityIds: string[];
  kind:
    | 'NEAREST'
    | 'TRACKING'
    | 'ENDPOINT'
    | 'CENTER'
    | 'FOOT'
    | 'TANGENT'
    | 'QUADRANT'
    | 'COINCIDENT'
    | 'MIDPOINT'
    | 'INTERSECTION'
    | 'POINT_ON_LINE'
    | 'GRID'
    | 'AXIS'
    | 'AXIS_DIRECTION'
    | 'POINT_ON_REFERENCE'
    | 'ORIGIN'
    | 'PARALLEL'
    | 'PERPENDICULAR'
    | 'PROJECTION_ALIGNMENT';
  distance: number;
  guide?: SnapGuide;
  equalLength?: { sourceId: string; length: number };
  pairedTangent?: { sourceId: string; contact: Vec2 };
}
export interface SnapOptions {
  exclude?: string[];
  hiddenLayers?: string[];
  grid?: boolean;
  gridSpacing?: number;
  projection?: boolean;
  threshold?: number;
  previous?: SnapCandidate;
  axes?: boolean;
  objects?: boolean;
  objectTypes?: readonly ObjectSnapType[];
  direction?: boolean;
  lineRelations?: boolean;
  trackedSourceIds?: ReadonlySet<string>;
}

export type OfferSnap = (
  position: Vec2,
  entityIds: string[],
  kind: SnapCandidate['kind'],
  reference?: GeometryTargetRef,
  label?: string,
  positionOnly?: boolean,
  guide?: SnapGuide,
  tracks?: SnapTrack[],
) => void;
