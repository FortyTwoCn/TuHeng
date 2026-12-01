import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import {
  addProjectionAxis,
  closestReference,
  axisDirection,
  cross,
  distance,
  localToSheet,
  resolveReference,
  sheetToLocal,
  solveDraftingSnap,
  sub,
  suggestAxisNames,
  targetFromKey,
  type AxisConstruction,
  type TrackingBase,
} from '@tuheng/geometry-core';
import type { EditorControls } from '../workspace/types';
import type { Hit } from '../viewport/interaction-controller';
import { draftingSnapControls } from '../viewport/drafting-snap-controls';

export type AxisDraft = {
  spec: AxisConstruction;
  phase: 'anchor' | 'direction' | 'side' | 'reference' | 'offset';
  preview?: AxisConstruction;
};
export function axisPairs(doc: GeometryDocument) {
  const systems = doc.auxiliarySystems ?? [],
    derived = new Set(systems.map((s) => s.newViewId));
  const base = doc.views.filter((v) => !derived.has(v.id));
  const pair = (retainedViewId: string, replacedViewId: string, parentId: string | null) => ({
    retainedViewId,
    replacedViewId,
    parentId,
  });
  const pairs = base.flatMap((r) =>
    base.flatMap((v) =>
      r !== v && r.mapping.some((a) => a !== 'y' && v.mapping.includes(a))
        ? [pair(r.id, v.id, null)]
        : [],
    ),
  );
  for (const s of systems)
    pairs.push(
      pair(s.newViewId, s.retainedViewId, s.id),
      pair(s.retainedViewId, s.newViewId, s.id),
    );
  return pairs;
}
export function startAxis(
  doc: GeometryDocument,
  pair: ReturnType<typeof axisPairs>[number],
  method: AxisConstruction['method'] = 'FREE',
): AxisDraft {
  return {
    spec: {
      ...pair,
      ...suggestAxisNames(doc, pair.replacedViewId),
      method,
      referenceEntityId: null,
      anchor: { x: 0, y: 0 },
      through: { x: 1, y: 0 },
      side: 1,
    },
    phase: method === 'FREE' ? 'anchor' : 'reference',
  };
}
export function defaultAxis(doc: GeometryDocument, selected: string[]) {
  const pairs = axisPairs(doc),
    system = doc.auxiliarySystems?.find((s) => selected.includes('system:' + s.id));
  const selectedPair = pairs.find(
    (p) =>
      p.retainedViewId === (system?.newViewId ?? doc.views[1]?.id) &&
      p.parentId === (system?.id ?? null),
  );
  return startAxis(doc, selectedPair ?? pairs[0]);
}
export function locateAxis(
  props: EditorControls,
  draft: AxisDraft,
  sheet: Vec2,
  pixels: number,
  threshold: number,
  paused: boolean,
  bases: readonly TrackingBase[],
) {
  const { spec, phase } = draft,
    doc = props.document,
    view = spec.retainedViewId;
  if (phase === 'reference' || phase === 'side') return { sheet };
  const origin = phase === 'direction' ? sheetToLocal(doc, view, spec.anchor) : undefined;
  const snap = solveDraftingSnap(doc, view, sheetToLocal(doc, view, sheet), pixels, {
    ...draftingSnapControls(props, threshold, paused),
    ortho: props.ortho,
    origins: origin ? [origin] : [],
    trackingBases: bases,
  });
  return { sheet: localToSheet(doc, view, snap.position), candidate: snap.candidate };
}
export function axisPlacement(
  doc: GeometryDocument,
  { phase, spec }: AxisDraft,
  p: Vec2,
): AxisConstruction | undefined {
  if (phase === 'direction')
    return distance(p, spec.anchor) > 1e-7 ? { ...spec, through: p } : undefined;
  if (phase !== 'side' && phase !== 'offset') return;
  const offset = cross(axisDirection(doc, spec), sub(p, spec.anchor));
  if (Math.abs(offset) < 1e-7) return;
  return { ...spec, anchor: phase === 'offset' ? p : spec.anchor, side: offset > 0 ? 1 : -1 };
}
export function axisClick(
  props: EditorControls,
  draft: AxisDraft,
  setDraft: (draft: AxisDraft | null) => void,
  p: Vec2,
  target?: Hit,
) {
  const { spec, phase } = draft,
    doc = props.document;
  if (phase === 'reference') {
    if (!target) throw Error('请选择保留面中的直线或轴');
    const ref = targetFromKey(target.id),
      line = resolveReference(doc, ref);
    if (!line.direction || (line.viewId && line.viewId !== spec.retainedViewId))
      throw Error('请选择保留面中的直线或轴');
    if (ref.kind === 'entity') {
      setDraft({
        spec: { ...spec, referenceEntityId: ref.entityId, anchor: closestReference(p, line) },
        phase: 'offset',
      });
    } else if (
      ref.kind === 'projectionAxis' ||
      (ref.kind === 'baseAxis' && ref.axisId !== 'x' && ref.axisId !== 'y' && ref.axisId !== 'z')
    ) {
      const referenceAxis =
        ref.kind === 'projectionAxis'
          ? ref
          : {
              kind: 'baseAxis' as const,
              axisId: ref.axisId as 'X' | 'Z' | 'Y_H' | 'Y_W' | 'MITER_45',
            };
      setDraft({
        spec: { ...spec, referenceAxis, anchor: closestReference(p, line) },
        phase: 'offset',
      });
    } else throw Error('请选择投影轴');
    return;
  }
  if (phase === 'anchor') {
    setDraft({ spec: { ...spec, anchor: p }, phase: 'direction' });
    return;
  }
  const placed = axisPlacement(doc, draft, p);
  if (!placed) throw Error(phase === 'direction' ? '轴的两点不能重合' : '请移向新轴的展开侧');
  if (phase === 'direction') {
    setDraft({ spec: placed, phase: 'side', preview: placed });
    return;
  }
  props.commit(addProjectionAxis(doc, placed, props.axisAuthorRole));
  setDraft(null);
  props.dispatch({ type: 'patch', patch: { panel: null } });
  props.report(placed.name + ' / ' + placed.viewName + ' 已创建');
}
