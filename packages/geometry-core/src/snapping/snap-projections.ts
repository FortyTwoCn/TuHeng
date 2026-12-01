/* 三等对齐按共同空间轴换算视图的排列与符号，追踪线再落回当前图纸框架。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, distance, dot, scale, sub, unit } from '../vectors';
import { localToSheet, orthographic, sheetDeltaToLocal, sheetToLocal } from '../sheet';
import { changedPlaneProjection } from '../projection-coordinates';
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
    const available = doc.entities
      .filter((e) => e.kind === 'point')
      .filter(
        (e) =>
          e.scope !== 'SHEET' &&
          !options.exclude?.includes(e.id) &&
          !options.hiddenLayers?.includes(e.layerId),
      );
    for (const axis of doc.auxiliarySystems ?? []) {
      const other =
        viewId === axis.newViewId
          ? axis.retainedViewId
          : viewId === axis.retainedViewId
            ? axis.newViewId
            : undefined;
      if (!other) continue;
      const direction = unit(sheetDeltaToLocal(doc, viewId, axis.positiveNormal));
      const replaced = available.filter((e) => e.viewId === axis.replacedViewId);
      for (const e of available) {
        if (e.viewId !== other) continue;
        const point = sheetToLocal(doc, viewId, localToSheet(doc, other, e.position));
        const aligned = add(point, scale(direction, dot(sub(p, point), direction)));
        if (distance(aligned, p) > threshold * 1.5) continue;
        push(
          aligned,
          [e.id],
          'PROJECTION_ALIGNMENT',
          undefined,
          '换面对齐 · 垂直于 ' + axis.name,
          false,
          undefined,
          [{ point, direction }],
        );
        if (viewId !== axis.newViewId) continue;
        const retained = localToSheet(doc, other, e.position);
        const group = doc.projectionGroups.find(
          (g) => g.kind === 'POINT' && g.entityIds.includes(e.id),
        );
        const matches = replaced.filter((q) =>
          group
            ? group.entityIds.includes(q.id)
            : Math.abs(
                dot(sub(localToSheet(doc, q.viewId, q.position), retained), axis.oldAxis.tangent),
              ) <= doc.settings.tolerance,
        );
        const match = matches.length === 1 ? matches[0] : undefined;
        if (!match) continue;
        const foot = sheetToLocal(
          doc,
          viewId,
          changedPlaneProjection(retained, localToSheet(doc, match.viewId, match.position), axis),
        );
        const tangent = unit(sheetDeltaToLocal(doc, viewId, axis.tangent));
        push(
          add(foot, scale(tangent, dot(sub(p, foot), tangent))),
          [e.id, match.id],
          'PROJECTION_ALIGNMENT',
          undefined,
          '距旧轴等距',
          false,
          undefined,
          [{ point: foot, direction: tangent }],
        );
      }
    }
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
