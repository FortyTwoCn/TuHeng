/* 使用 SVG 实际变换更新准星、追踪基点和不落笔时的预览。 */
import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { Vec2 } from '@tuheng/contracts';
import {
  drawingViewAt,
  formatGeometryError,
  nearestContourPoint,
  snapCandidates,
  sheetToLocal,
  type Bounds,
} from '@tuheng/geometry-core';
import { hitTargets, type Hit } from './interaction-controller';
import { axisPlacement, locateAxis } from '../commands/axis-command';
import { constructionGuide } from '../commands/projection-command';
import { draftingSnapControls } from './drafting-snap-controls';
import { coordinateReadout, pointerOnSheet, viewportThresholds } from './viewport-coordinates';
import type { useViewportCommandPointer } from './useViewportCommandPointer';
import type { useViewportEdits } from './useViewportEdits';
import type { useViewportDraft } from './useViewportDraft';
import type { ViewportProps } from './viewport-types';

export function useViewportHover(
  props: ViewportProps,
  svg: RefObject<SVGSVGElement | null>,
  box: Bounds,
  scale: number,
  draft: ReturnType<typeof useViewportDraft>,
  command: ReturnType<typeof useViewportCommandPointer>,
  edits: ReturnType<typeof useViewportEdits>,
) {
  const { document: doc, readOnly, tool, viewId } = props;
  const { cad, locate, setCadCursor, setCandidate, tracking } = command;
  const { operationView, setPreview, setPreviewDoc } = draft;
  const { placingGrip } = edits;
  const crosshair = useRef<SVGGElement>(null);
  const [hoverView, setHoverView] = useState<string>();
  const [inspectId, setInspectId] = useState<string>();
  const inspected =
    readOnly && !props.playback ? doc.entities.find((e) => e.id === inspectId) : undefined;
  const inverse = () => svg.current?.getScreenCTM()?.inverse();
  const local = (pointer: { clientX: number; clientY: number }, transform = inverse()) =>
    pointerOnSheet(pointer, transform);
  function cssScale() {
    const m = svg.current?.getScreenCTM();
    return m ? Math.hypot(m.a, m.b) : scale;
  }
  const fail = (error: unknown) => props.report(formatGeometryError(error));

  function showCursor(sheet: Vec2, frameId: string) {
    if (crosshair.current) {
      crosshair.current.setAttribute(
        'transform',
        `translate(${sheet.x} ${-sheet.y}) scale(${1 / scale})`,
      );
      crosshair.current.style.visibility = 'visible';
    }
    props.cursorStatusRef?.current?.replaceChildren(coordinateReadout(doc, frameId, sheet));
  }

  function drawingFrame(p: Vec2, target?: Hit) {
    if (cad && (cad.points.length || cad.ids.length)) return cad.viewId;
    if (operationView) return operationView;
    const ref = props.session.construction?.reference;
    const entity =
      ref?.kind === 'entity' ? doc.entities.find((e) => e.id === ref.entityId) : undefined;
    if (entity && entity.scope !== 'SHEET') return entity.viewId;
    // 新笔迹按落点所在图纸区域确定投影。显式引用或编辑既有对象时沿用对象的视图。
    const usesExisting =
      (cad ? cad.phase === 'selection' : tool === 'select') ||
      (props.session.construction?.phase === 'position' &&
        (target?.kind === 'point' || target?.kind === 'endpoint'));
    return drawingViewAt(
      doc,
      p,
      hoverView ?? viewId,
      usesExisting && target?.kind !== 'reference' ? target?.id : undefined,
    );
  }

  function visibleHits(hits: Hit[]) {
    if (!props.playback) return hits;
    return hits.filter(
      (h) =>
        h.kind === 'reference' ||
        svg.current?.querySelector('[data-entity-id="' + CSS.escape(h.id) + '"]'),
    );
  }
  function move(e: PointerEvent<Element>, sheet: Vec2) {
    const frameId = cad ? drawingViewAt(doc, sheet, hoverView ?? viewId) : drawingFrame(sheet);
    showCursor(sheet, frameId);
    setHoverView(frameId);
    const threshold = viewportThresholds(e.pointerType).snap;
    if (readOnly || (props.hoverEntity && e.pointerType !== 'touch')) {
      const hits = hitTargets(doc, sheet, cssScale(), box, props.hiddenLayers, [], props.axes, 9);
      const hit = visibleHits(hits)[0];
      if (readOnly) setInspectId(hit?.id);
      if (props.hoverEntity && e.pointerType !== 'touch') {
        const entity = hit && hit.kind !== 'reference' && doc.entities.find((e) => e.id === hit.id);
        props.hoverEntity(
          entity
            ? {
                id: entity.id,
                viewId: entity.viewId,
                point: nearestContourPoint(doc, entity, sheetToLocal(doc, entity.viewId, sheet)),
              }
            : hit?.id,
        );
      }
    }
    if (draft.axisDraft && !readOnly) {
      const axis = draft.axisDraft;
      const pick = locateAxis(props, axis, sheet, cssScale(), threshold, e.altKey, tracking.active);
      setCandidate(pick.candidate ?? null);
      command.setCandidateView(axis.spec.retainedViewId);
      draft.setAxisDraft({ ...axis, preview: axisPlacement(doc, axis, pick.sheet) });
      return;
    }
    if (placingGrip && !readOnly) {
      try {
        edits.previewGrip(doc, placingGrip, sheet, cssScale(), threshold, e.altKey);
      } catch {
        setPreviewDoc(null);
        setCandidate(null);
      }
      return;
    }
    if (cad) {
      const pick = locate(cad, sheet, frameId, cssScale(), threshold, e.altKey, true);
      setCadCursor({ op: cad, pick });
      return;
    }
    if (!readOnly && tool === 'select' && props.tracking) {
      const options = draftingSnapControls(props, threshold, e.altKey);
      const snap = options.enabled
        ? snapCandidates(
            doc,
            frameId,
            sheetToLocal(doc, frameId, sheet),
            cssScale(),
            undefined,
            options,
          )[0]
        : undefined;
      tracking.visit(frameId, snap);
    }
    if (props.session.construction) {
      try {
        const path = constructionGuide(doc, props.session.construction, frameId, sheet);
        setPreview(path ?? []);
      } catch (error) {
        setPreview([]);
        fail(error);
      }
    }
  }

  function leave(pinned: boolean) {
    props.hoverEntity?.();
    command.leaveTrackingHover();
    if (readOnly) setInspectId(undefined);
    if (!pinned && crosshair.current) crosshair.current.style.visibility = 'hidden';
  }
  function clear() {
    setInspectId(undefined);
    setHoverView(undefined);
  }
  return {
    crosshair,
    inspected,
    cssScale,
    inverse,
    local,
    drawingFrame,
    visibleHits,
    showCursor,
    setHoverView,
    move,
    leave,
    clear,
  };
}
