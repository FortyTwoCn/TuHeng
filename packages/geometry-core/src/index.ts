export * from './projections';
export * from './math';
export * from './document/document';
export * from './document/answer-document';
export * from './document/document-editing';
export * from './document/document-copy';
export { DocumentHistory } from './document/document-history';
export { pointReferences } from './document/entity-coordinates';
export * from './document/document-json';
export { formatGeometryError } from './document/json-issues';
export * from './animation/construction-animation';
export {
  evaluateConstructionAnimationState,
  type ConstructionVisual,
  type ConstructionVisualRole,
} from './animation/construction-state';
export { deriveDefaultConstructionAnimation } from './animation/construction-defaults';
export { inspectDrawing } from './audit/drawing-audit';
export {
  drawingAuditReport,
  type DrawingAuditCheck,
  type DrawingAuditMarker,
  type DrawingAuditReport,
} from './audit/audit-report';
export type { AuditedDrawingView } from './audit/audit-view';
export {
  projectionPlaneAxes,
  toProjectionPlane,
  type DrawingView,
  type ProjectionDirection,
  type SolidAxis,
} from './projection-coordinates';
export * from './reconstruction/solid-reconstruction';
export * from './projection-frames';
export type { SolidSurface } from './reconstruction/solid-surfaces';
export {
  surfacesAtEntityPoint,
  type SurfaceLinkedSpan,
} from './reconstruction/surface-linked-spans';
export type { AuxiliaryPlane } from './reconstruction/auxiliary-planes';
export type { ReconstructedSpatial3D } from './reconstruction/spatial-reconstruction';
export * from './analysis';
export * from './pen';
export { snapCandidates, snapCandidateSet, intersectionCandidates } from './snapping/snapping';
export { confirmSnap } from './snapping/snap-confirm';
export { interactionThresholds } from './snapping/snap-tolerances';
export { isPointFeature, segmentSatisfiesGuide } from './snapping/snap-ranking';
export type {
  SnapCandidate,
  SnapGuide,
  SnapTrack,
  SnapOptions,
  ObjectSnapType,
} from './snapping/snap-types';
export * from './tools';
export * from './selection';
export * from './planes';

export * from './sheet';
export * from './projection-systems';
export * from './projection-axis-edit';
export * from './topology';
export * from './dependencies';
export * from './svg';
export * from './references';
export * from './marquee';
export * from './preview';
export * from './commands';
export * from './reference-relations';

export * from './curves';
export * from './snapping/curve-snapping';
export * from './snapping/pen-snapping';
export * from './cad/session/cad-registry';
export type { CadSession } from './cad/session/cad-session-types';
export { cadStep } from './cad/session/cad-session';
export type { CadEvent, CadStepResult } from './cad/session/cad-events';
export { startCadSession, cadPrompt } from './cad/session/cad-session-state';
export { cadDraftingOptions } from './cad/session/cad-session-parameters';
export { cadPreview } from './cad/session/cad-preview';
export { setCadAppearance } from './cad/cad-properties';
export { restoreCadLineSession } from './cad/session/cad-line-history';
export * from './cad/cad-input';
export * from './cad/cad-package';
export * from './cad/cad-transforms';
export * from './reference/reference-copy';
export * from './cad/cad-cut';
export { cornerAt, type CornerSpec } from './cad/cad-corners';
export * from './cad/cad-geometry';
export { dimensionValue } from './cad/cad-dimension-drawing';
export type { CadDrawing, CadText } from './cad/cad-drawing-shapes';
export * from './cad/hatch';
export * from './grips';
export * from './snapping/drafting-guides';
export {
  solveDraftingSnap,
  trackingCandidate,
  type DraftingSnapOptions,
} from './snapping/composite-snapping';
export * from './cad/engineering-parameters';
export * from './dxf/dxf-export';
export * from './dxf/dxf-import';
export { DXF_MAX_BYTES, decodeDxfBytes } from './dxf/dxf-format';
export * from './drafting-styles';
