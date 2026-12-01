/* 组装视口输入和预览，让手势、选集、导航与命令在同一文档作用域内协作。 */
import { useRef, useMemo, useEffect, useCallback, useState, type PointerEvent } from 'react';
import { formatGeometryError } from '@tuheng/geometry-core';
import { defaultAxis } from '../commands/axis-command';
import type { Gesture } from './selection-gesture';
import type { DynamicInputHandle } from './DynamicLineInput';
import { useViewportCamera } from './useViewportCamera';
import { useViewportCommandPointer } from './useViewportCommandPointer';
import { useViewportEdits } from './useViewportEdits';
import { useViewportHover } from './useViewportHover';
import { useViewportSelection } from './useViewportSelection';
import { useViewportInputLifecycle } from './useViewportInputLifecycle';
import { useViewportPointerSession } from './useViewportPointerSession';
import { useViewportDraft } from './useViewportDraft';
import { gestureOutdated, useViewportPointerHandlers } from './viewport-pointer-handlers';
import { useViewportKeyboard } from './viewport-keyboard';
import { viewportPresentation } from './viewport-presentation';
import type { ViewportProps } from './viewport-types';

export function useViewportInteractions(props: ViewportProps) {
  const { document: doc, viewId, tool, onCameraChange, report, revision, readOnly } = props;
  const svg = useRef<SVGSVGElement>(null);
  const dynamicInput = useRef<DynamicInputHandle>(null);
  const gesture = useRef<Gesture | null>(null);
  const altHeld = useRef(false);
  const busy = useCallback(() => !!gesture.current, []);
  const { size, box, setPan, zoomAt } = useViewportCamera(
    svg,
    doc,
    props.zoom,
    props.fit,
    props.focusKey,
    viewId,
    busy,
    props.fitTeachingViewport,
  );
  useEffect(() => onCameraChange(box), [box, onCameraChange]);
  const scale = size.width / box.width;

  const selectingAxis = !readOnly && props.session.panel === 'axis';
  const selectedAxis = props.selected.find((id) => id.startsWith('system:'));
  const initialAxis = useMemo(
    () => (selectingAxis ? defaultAxis(doc, selectedAxis ? [selectedAxis] : []) : null),
    [selectingAxis, doc, selectedAxis],
  );
  const draft = useViewportDraft(initialAxis);
  const {
    setPreview,
    setPreviewDoc,
    setState,
    setSteps,
    setAxisDraft,
    setOperationView,
    axisDraft,
    steps,
  } = draft;
  const command = useViewportCommandPointer(props, {
    svg,
    box,
    setPreviewDoc,
    setPreview,
    setState,
  });
  const { cad, candidate, setCandidate, setCandidateView, tracking, resetPointer, skippedPick } =
    command;
  const edits = useViewportEdits(props, {
    candidate,
    setCandidate,
    setCandidateView,
    setPreviewDoc,
    setState,
    tracked: tracking.active,
    resetPreview() {
      draft.clearSteps();
      setCandidate(null);
    },
  });
  const hover = useViewportHover(props, svg, box, scale, draft, command, edits);
  const selection = useViewportSelection(props, box, steps, axisDraft);
  const pointer = useViewportPointerSession({ svg, gesture, zoomAt, tool, cadActive: !!cad });
  const { clear: clearPointerSession, discardMotion } = pointer;
  const { clear: clearTracking } = tracking;
  const { setDragMeasure, setDragFields, setPickedGrip, setInterrupted } = edits;
  const { setMarquee } = selection;
  const cancel = useCallback(() => {
    const g = gesture.current;
    if (g?.state === 'drawingStroke' && g.samples.length >= 2) {
      setInterrupted(g);
      report('笔迹输入中断，可恢复已采集轨迹');
    }
    gesture.current = null;
    clearPointerSession();
    setPreview([]);
    setPreviewDoc(null);
    resetPointer();
    altHeld.current = false;
    setDragMeasure(undefined);
    setDragFields(undefined);
    clearTracking();
    setPickedGrip(undefined);
    setMarquee(null);
    setSteps([]);
    setOperationView(undefined);
    setState('idle');
  }, [
    clearPointerSession,
    clearTracking,
    report,
    resetPointer,
    setDragFields,
    setDragMeasure,
    setInterrupted,
    setMarquee,
    setOperationView,
    setPickedGrip,
    setPreview,
    setPreviewDoc,
    setState,
    setSteps,
  ]);

  const prefix = cad?.prefix;
  const [previous, setPrevious] = useState({ revision, tool, prefix, readOnly });
  const documentChanged = previous.revision !== revision;
  const toolChanged = previous.tool !== tool || previous.readOnly !== readOnly;
  if (documentChanged || toolChanged || previous.prefix !== prefix) {
    setPrevious({ revision, tool, prefix, readOnly });
    draft.clearSteps();
    command.setCadCursor(null);
    setCandidate(null);
    setDragMeasure(undefined);
    setDragFields(undefined);
    if (documentChanged || toolChanged) {
      hover.clear();
      selection.clearOverlap();
      setMarquee(null);
      draft.setConstructionPreview(null);
      setState('idle');
    }
  }
  function refreshSnap(pressed: boolean) {
    const g = gesture.current;
    if (g) {
      if (g.state === 'panning' || g.state === 'movingRuler' || gestureOutdated(g, props)) return;
      if (g.grip && g.next) edits.updateGrip(g, g.last);
      else if (cad && g.cadId === cad.commandId)
        command.updateCadCursor(cad, g.last, g, !!g.pausedSnap || pressed);
      else if (g.raw && g.hit) edits.drag(g, g.last);
      else if (g.state === 'drawingStroke' && pressed) setCandidate(null);
      return;
    }
    command.refreshHover(pressed);
  }

  useViewportInputLifecycle({
    props,
    svg,
    gesture,
    altHeld,
    skippedPick,
    cad,
    operationPending: !!(axisDraft || edits.placingGrip || steps.length),
    cancel,
    cancelProjection: () => {
      if (axisDraft) props.dispatch({ type: 'patch', patch: { panel: null } });
      setAxisDraft(null);
      setSteps([]);
    },
    altRefresh(pressed) {
      altHeld.current = pressed;
      if (pressed && gesture.current) gesture.current.pausedSnap = true;
      refreshSnap(pressed);
    },
    refreshCurrentSnap: () => refreshSnap(altHeld.current),
  });

  const { down, up, move } = useViewportPointerHandlers(
    {
      props,
      box,
      command,
      edits,
      fail: (error) => report(formatGeometryError(error)),
      projection: draft,
      selection,
      preview: draft,
    },
    {
      canvas: () => svg.current,
      currentGesture: () => gesture.current,
      setGesture: (next) => {
        gesture.current = next;
      },
      pointer,
      hover,
      selection,
      draft,
      setPan,
      cancel,
    },
  );
  const keyboard = useViewportKeyboard(props, {
    focusCanvas: () => svg.current?.focus({ preventScroll: true }),
    busy,
    axisDraft,
    command,
    startInput: (key) => dynamicInput.current?.start(key),
    flushMotion: pointer.flushMotion,
    measuring: !!edits.dragMeasure,
  });
  const presentation = viewportPresentation(props, draft, command, edits);
  function cancelPointer(id: number) {
    if (gesture.current?.id === id || pointer.hasPointer(id)) cancel();
  }

  return {
    ...presentation,
    ...keyboard,
    svg,
    box,
    size,
    scale,
    cad,
    tracking,
    skippedPick,
    dynamicInput,
    cancel,
    down,
    up,
    activeCursor: command.activeCursor,
    precision: command.precision,
    crosshair: hover.crosshair,
    inspected: hover.inspected,
    state: draft.state,
    previewDoc: draft.previewDoc,
    preview: draft.preview,
    setPreview,
    axisDraft,
    setAxisDraft,
    setConstructionPreview: draft.setConstructionPreview,
    marquee: selection.marquee,
    overlap: selection.overlap,
    clearOverlap: selection.clearOverlap,
    dragMeasure: edits.dragMeasure,
    dragFields: edits.dragFields,
    setDragFields,
    dragError: edits.dragError,
    setDragError: edits.setDragError,
    commitDrag: () => edits.commitDrag(cancel, () => svg.current?.focus({ preventScroll: true })),
    placingGrip: edits.placingGrip,
    lastSnap: edits.lastSnap,
    setLastSnap: edits.setLastSnap,
    lastPen: edits.lastPen,
    setLastPen: edits.setLastPen,
    interrupted: edits.interrupted,
    setInterrupted,
    accept: edits.accept,
    doubleClick(event: React.MouseEvent<SVGSVGElement>) {
      if (!edits.placingGrip) selection.doubleClick(hover.local(event), hover.cssScale());
    },
    queueMove: (event: PointerEvent<Element>) => pointer.queueMove(event, move),
    resumeCoveredHover: (event: PointerEvent<HTMLElement>) =>
      pointer.resumeCoveredHover(event, move),
    toggleSnapPreview() {
      if (gesture.current) {
        gesture.current.pausedSnap = true;
        refreshSnap(true);
      } else if (cad) command.setSkippedPick(skippedPick === cad.prefix ? null : cad.prefix);
      svg.current?.focus({ preventScroll: true });
    },
    enterPointer(event: PointerEvent<SVGSVGElement>) {
      if (cad && !gesture.current && event.pointerType !== 'touch') pointer.queueMove(event, move);
    },
    clearHover() {
      const captured = pointer.pointerCount() > 0;
      if (!captured) discardMotion();
      hover.leave(captured);
    },
    cancelPointer,
  };
}

export type ViewportInteractions = ReturnType<typeof useViewportInteractions>;
