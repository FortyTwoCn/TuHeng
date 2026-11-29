/* 追踪基点绑定取点作用域。连续落点和画线可跨新增提交保留仍然存在的来源。 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { GeometryDocument } from '@tuheng/contracts';
import { distance, isPointFeature, trackingBase, type SnapCandidate } from '@tuheng/geometry-core';

type Retained = { base: ReturnType<typeof trackingBase>; sourceIds: string[] };
type TrackingScope = string | object;

export function useDraftingTracking(
  doc: GeometryDocument,
  scope: TrackingScope | undefined,
  enabled: boolean,
  hiddenLayers: string[],
) {
  const hover = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const [state, setState] = useState<{ scope: TrackingScope; bases: Retained[] }>();
  if (state && state.scope !== scope) setState(undefined);
  const isVisible = ({ sourceIds }: Retained) =>
    sourceIds.every((id) =>
      doc.entities.some((entity) => entity.id === id && !hiddenLayers.includes(entity.layerId)),
    );
  const active =
    enabled && state?.scope === scope
      ? (state?.bases ?? []).filter(isVisible).map(({ base }) => base)
      : [];
  const leave = useCallback(() => {
    if (hover.current) clearTimeout(hover.current.timer);
    hover.current = undefined;
  }, []);
  const clear = useCallback(() => {
    leave();
    setState(undefined);
  }, [leave]);
  useLayoutEffect(() => leave, [doc, scope, enabled, hiddenLayers, leave]);

  function visit(viewId: string, snap?: SnapCandidate) {
    if (!enabled || !scope || !snap || !isPointFeature(snap)) {
      leave();
      return;
    }
    const id = viewId + ':' + snap.position.x.toFixed(7) + ',' + snap.position.y.toFixed(7);
    if (hover.current?.id === id) return;
    leave();
    const base = trackingBase(doc, viewId, snap, { hiddenLayers });
    hover.current = {
      id,
      timer: setTimeout(() => {
        setState((previous) => {
          const bases = previous?.scope === scope ? previous.bases.filter(isVisible) : [];
          const existing = bases.find(
            (entry) =>
              entry.base.viewId === viewId && distance(entry.base.position, base.position) < 1e-7,
          );
          return {
            scope,
            bases: existing
              ? bases.filter((entry) => entry !== existing)
              : [...bases.slice(-7), { base, sourceIds: snap.entityIds }],
          };
        });
      }, 400),
    };
  }

  return { active, visit, leave, clear };
}
