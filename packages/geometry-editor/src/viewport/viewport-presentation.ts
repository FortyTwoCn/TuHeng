import { distance, isPointFeature, localToSheet } from '@tuheng/geometry-core';
import type { useViewportCommandPointer } from './useViewportCommandPointer';
import type { useViewportDraft } from './useViewportDraft';
import type { useViewportEdits } from './useViewportEdits';
import type { ViewportProps } from './viewport-types';

export function viewportPresentation(
  props: ViewportProps,
  draft: ReturnType<typeof useViewportDraft>,
  command: ReturnType<typeof useViewportCommandPointer>,
  edits: ReturnType<typeof useViewportEdits>,
) {
  const { document: doc, tool, viewId } = props;
  const { constructionPreview, previewDoc, steps, operationView } = draft;
  const { cad, hoverSnap, candidateView, candidate, precision } = command;
  const { exactPreview, dragMeasure } = edits;
  const draftCandidate = precision.drawingLine ? precision.linePreview?.snap : candidate;
  const showHover =
    hoverSnap &&
    (hoverSnap.viewId !== candidateView ||
      !draftCandidate ||
      !isPointFeature(draftCandidate) ||
      distance(hoverSnap.snap.position, draftCandidate.position) >= 1e-7);
  const shownCandidate = showHover ? hoverSnap.snap : draftCandidate;
  const shownDrag = exactPreview?.document ?? previewDoc;
  const activeConstruction =
    constructionPreview?.revision === props.revision ? constructionPreview.next : undefined;
  const sceneDocument =
    (props.session.construction?.phase === 'confirm' ? activeConstruction : undefined) ??
    shownDrag ??
    precision.commandPreview ??
    doc;
  const points = cad
    ? cad.points.map((p) => localToSheet(doc, cad.viewId, p))
    : tool === 'box'
      ? steps
      : steps.map((p) => localToSheet(doc, operationView ?? viewId, p));
  const gripTip = exactPreview?.tip ?? dragMeasure?.tip;
  const gripSheet = dragMeasure && gripTip && localToSheet(doc, dragMeasure.viewId, gripTip);

  return {
    shownCandidate,
    candidateView: showHover ? hoverSnap.viewId : candidateView,
    sceneDocument,
    shownDrag,
    points,
    gripSheet,
    gripTip,
    activeConstruction,
  };
}
