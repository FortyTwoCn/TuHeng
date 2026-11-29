/* 三等对齐按共同空间轴换算视图的排列与符号，追踪线再落回当前图纸框架。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { distance } from '../vectors';
import { localToSheet, orthographic, sheetToLocal } from '../sheet';
import type { OfferSnap, SnapOptions } from './snap-types';

export function offerProjectionSnaps(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  threshold: number,
  options: SnapOptions,
  push: OfferSnap,
) {
  if (options.projection && orthographic(doc)) {
    const derived = new Set(doc.auxiliarySystems?.map((a) => a.newViewId)),
      view = doc.views.find((v) => v.id === viewId);
    if (view && !derived.has(viewId))
      for (const e of doc.entities)
        if (
          e.kind === 'point' &&
          e.viewId !== viewId &&
          !derived.has(e.viewId) &&
          !options.exclude?.includes(e.id) &&
          !options.hiddenLayers?.includes(e.layerId)
        ) {
          const other = doc.views.find((v) => v.id === e.viewId);
          if (!other) continue;
          for (const axis of view.mapping.filter((a) => other.mapping.includes(a))) {
            const i = view.mapping.indexOf(axis),
              j = other.mapping.indexOf(axis),
              value = (j === 0 ? e.position.x : e.position.y) * other.signs[j] * view.signs[i];
            const twoPlane = doc.editorType === 'VH_PROJECTION';
            const aligned = i === 0 ? { x: value, y: p.y } : { x: p.x, y: value };
            if (distance(aligned, p) > threshold * 1.5) continue;
            const source = sheetToLocal(doc, viewId, localToSheet(doc, other.id, e.position));
            const relation = axis === 'x' ? '长对正' : axis === 'z' ? '高平齐' : '宽相等';
            push(
              aligned,
              [e.id],
              'PROJECTION_ALIGNMENT',
              undefined,
              twoPlane ? 'V-H 长对正' : `${view.name}-${other.name} ${relation}`,
              false,
              undefined,
              [
                {
                  point: i === 0 ? { x: value, y: source.y } : { x: source.x, y: value },
                  direction: i === 0 ? { x: 0, y: 1 } : { x: 1, y: 0 },
                },
              ],
            );
          }
        }
  }
}
