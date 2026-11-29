/* 统一应用点选和框选过滤，管理重叠候选和双击属性。 */
import { useState } from 'react';
import type { Vec2 } from '@tuheng/contracts';
import { editable, type Bounds } from '@tuheng/geometry-core';
import { hitTargets, type Hit } from './interaction-controller';
import { marqueeTargets, type Gesture } from './selection-gesture';
import type { Marquee } from './ViewportScene';
import type { AxisDraft } from '../commands/projection-command';
import type { ViewportProps } from './viewport-types';

export function useViewportSelection(
  props: ViewportProps,
  box: Bounds,
  steps: Vec2[],
  axisDraft: AxisDraft | null,
) {
  const { document: doc, readOnly, role, tool } = props;
  const cad = props.cad.session;
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  const [overlap, setOverlap] = useState<{ hits: Hit[]; position: Vec2 }>();

  function filtered(hits: Hit[]) {
    return props.typeFilter && !cad && !props.session.construction && !axisDraft
      ? hits.filter((h) => doc.entities.find((e) => e.id === h.id)?.kind === props.typeFilter)
      : hits;
  }
  function updateMarquee(g: Gesture, p: Vec2) {
    const next = marqueeTargets(g, p, props, steps);
    setMarquee(next);
    return next.ids;
  }

  function doubleClick(sheet: Vec2, pixelsPerMm: number) {
    if (readOnly || cad || tool !== 'select' || props.session.construction) return;
    const id = filtered(
      hitTargets(doc, sheet, pixelsPerMm, box, props.hiddenLayers, props.selected, false),
    )[0]?.id;
    const entity = doc.entities.find((e) => e.id === id);
    if (
      !entity ||
      !['text', 'dimension', 'engineeringAnnotation', 'symbol'].includes(entity.kind) ||
      !editable(doc, entity, role)
    )
      return;
    props.select([entity.id]);
    props.dispatch({ type: 'patch', patch: { panel: 'properties' } });
  }

  return {
    marquee,
    setMarquee,
    overlap,
    clearOverlap: () => setOverlap(undefined),
    setOverlaps: (hits: Hit[], position: Vec2) =>
      setOverlap(hits.length > 1 ? { hits, position } : undefined),
    filtered,
    updateMarquee,
    doubleClick,
  };
}
