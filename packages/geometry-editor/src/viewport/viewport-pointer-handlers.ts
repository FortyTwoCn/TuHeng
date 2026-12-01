/* 将捕获的按下、移动与抬起分派给导航、画图手势和预览。松手前禁止提交过期手势。 */
import { useEffectEvent, useLayoutEffect, type PointerEvent } from 'react';
import type { Vec2 } from '@tuheng/contracts';
import { sub } from '@tuheng/geometry-core';
import type { Gesture } from './selection-gesture';
import { beginViewportGesture } from './viewport-gesture-start';
import { appendPenSample, type useViewportPointerSession } from './useViewportPointerSession';
import {
  finishDraftingGesture,
  moveDraftingGesture,
  type DraftingGestureContext,
} from './drafting-gesture';
import type { useViewportDraft } from './useViewportDraft';
import type { useViewportHover } from './useViewportHover';
import type { useViewportSelection } from './useViewportSelection';
import type { ViewportProps } from './viewport-types';

export function gestureOutdated(gesture: Gesture, props: ViewportProps) {
  return (
    gesture.revision !== props.revision ||
    gesture.tool !== props.tool ||
    gesture.cadPrefix !== props.cad.session?.prefix ||
    gesture.readOnly !== props.readOnly
  );
}

export function useViewportPointerHandlers(
  drawing: DraftingGestureContext,
  {
    canvas,
    currentGesture,
    setGesture,
    pointer,
    hover,
    selection,
    draft,
    setPan,
    cancel,
  }: {
    canvas: () => SVGSVGElement | null;
    currentGesture: () => Gesture | null;
    setGesture: (gesture: Gesture | null) => void;
    pointer: ReturnType<typeof useViewportPointerSession>;
    hover: ReturnType<typeof useViewportHover>;
    selection: ReturnType<typeof useViewportSelection>;
    draft: ReturnType<typeof useViewportDraft>;
    setPan: (update: (pan: Vec2) => Vec2) => void;
    cancel: () => void;
  },
) {
  const { props, box, command, edits, fail } = drawing;
  const { tool } = props;
  const { cad, locate, updateCadCursor, setCadCursor, setCandidate, skippedPick } = command;
  const {
    dragFields,
    dragMeasure,
    placingGrip,
    setDragMeasure,
    setDragFields,
    setDragError,
    setLastSnap,
    setLastPen,
    setInterrupted,
  } = edits;
  const { state, axisDraft, setPreview, setPreviewDoc, setState } = draft;
  const { setMarquee } = selection;
  const invalidate = useEffectEvent(() => {
    pointer.discardMotion();
    const active = currentGesture();
    if (active && gestureOutdated(active, props)) cancel();
    else if (!active && pointer.pointerCount()) {
      pointer.clear();
      setState('idle');
    }
  });
  useLayoutEffect(() => invalidate(), [props.revision, tool, cad?.prefix, props.readOnly]);

  function inputPoint(event: PointerEvent<Element>, inverse?: DOMMatrix) {
    return cad && event.pointerType === 'touch' && props.touchOffset && pointer.pointerCount() < 2
      ? hover.local({ clientX: event.clientX, clientY: event.clientY - 32 }, inverse)
      : hover.local(event, inverse);
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && !(e.pointerType === 'mouse' && e.button === 1)) return;
    const inverse = hover.inverse();
    if (!inverse) return;
    e.preventDefault();
    canvas()?.focus({ preventScroll: true });
    selection.clearOverlap();
    // 笔尖落下后固定本次笔迹的坐标变换。掌触不能切换到双指导航。
    if (currentGesture()?.penOwnsInput && e.pointerType === 'touch') return;
    if (pointer.pointerCount() >= 2) return;
    if (dragMeasure && !currentGesture()) {
      setDragMeasure(undefined);
      setDragFields(undefined);
      setPreviewDoc(null);
      setDragError('');
    }
    if (pointer.capture(e)) {
      setGesture(null);
      setPreviewDoc(null);
      setDragMeasure(undefined);
      setDragFields(undefined);
      setPreview([]);
      setCadCursor(null);
      setCandidate(null);
      setMarquee(null);
      setState('pinching');
      return;
    }
    if (!['select', 'pan', 'box'].includes(tool) || props.session.construction || axisDraft) {
      setLastSnap(null);
      setLastPen(null);
      setInterrupted(null);
    }
    const p = inputPoint(e);
    const { draft, pan } = beginViewportGesture(e, p, {
      props,
      box,
      inverse,
      scale: hover.cssScale(),
      placingGrip,
      skippedPick,
      filtered: (hits) => selection.filtered(hover.visibleHits(hits)),
      drawingFrame: hover.drawingFrame,
    });
    const frameId = draft.viewId;
    hover.showCursor(p, frameId);
    setGesture(draft);
    if (cad && !pan && !cad.points.length && ['segment', 'line'].includes(cad.commandId))
      draft.cadFirst = locate(cad, p, frameId, draft.scale, draft.snapPixels, e.altKey);
    if (
      cad?.points.length &&
      draft.state === 'pressed' &&
      (cad.commandId === 'segment' || cad.commandId === 'line') &&
      (e.pointerType === 'touch' || e.pointerType === 'pen')
    ) {
      // 手指和无悬停的笔在按下时就显示落点，松开才接受，第二指仍可接管导航。
      updateCadCursor(cad, p, draft, !!draft.pausedSnap);
    }
    setState(draft.state);
    if (!pan && !axisDraft) {
      hover.setHoverView(draft.viewId);
      props.dispatch({ type: 'patch', patch: { active: draft.viewId } });
    }
  }
  function move(e: PointerEvent<Element>) {
    if (currentGesture()?.penOwnsInput && e.pointerType === 'touch') return;
    if (!pointer.hasPointer(e.pointerId)) {
      hover.move(e, inputPoint(e));
      return;
    }
    const g = currentGesture();
    if (!g || g.id !== e.pointerId) return;
    if (gestureOutdated(g, props)) {
      cancel();
      props.report('文档已更新，已取消未提交拖动');
      return;
    }
    const p = inputPoint(e, g.inverse);
    hover.showCursor(p, g.viewId);
    if (g.state === 'movingRuler') {
      props.onRulerChange({
        ...props.ruler,
        origin: {
          x: props.ruler.origin.x + p.x - g.last.x,
          y: props.ruler.origin.y + p.y - g.last.y,
        },
      });
      g.last = p;
      return;
    }
    if (g.state === 'panning') {
      const delta = sub({ x: e.clientX, y: e.clientY }, g.screen);
      setPan((v) => ({ x: v.x - delta.x / g.scale, y: v.y + delta.y / g.scale }));
      g.screen = { x: e.clientX, y: e.clientY };
      return;
    }
    moveDraftingGesture(g, p, e.altKey, drawing);
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    if (!pointer.hasPointer(e.pointerId)) return;
    const releasedPinch = pointer.release(e.pointerId);
    const g = currentGesture();
    const wasPinching = releasedPinch || state === 'pinching';
    if (g && g.id !== e.pointerId) return;
    setGesture(null);
    setPreview([]);
    if (!dragFields) setPreviewDoc(null);
    setCandidate(null);
    setState('idle');
    // 先清空手势再释放捕获。正常松手触发的 lostpointercapture 不算意外中断。
    const node = canvas();
    if (node?.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
    if (wasPinching) return;
    // 已填写的精确尺寸由用户确认。松手仅保留预览，避免再次提交。
    if (g && dragMeasure && dragFields) return;
    setDragMeasure(undefined);
    setDragFields(undefined);
    if (g)
      try {
        if (gestureOutdated(g, props)) throw new Error('文档已更新，已取消未提交操作');
        const p = inputPoint(e, g.inverse);
        if (g.tool === 'pen') appendPenSample(g, p, e.pressure);
        finishDraftingGesture(g, p, drawing);
      } catch (error) {
        fail(error);
      }
  }

  return { down, up, move };
}
