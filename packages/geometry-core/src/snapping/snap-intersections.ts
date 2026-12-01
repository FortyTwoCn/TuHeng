/* 有限边、射线和延长线分别验证参数范围。传宽线是跨视图取交的唯一例外。 */
import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import { nearestOnShape } from '../primitives/parametric-geometry';
import { shapeIntersections } from '../primitives/boundary-intersections';
import { referenceKey } from '../references';
import { add, cross, distance, dot, length, sub, unit } from '../vectors';
import { containsLineParameter, lineGeometry, foot } from '../primitives/line-geometry';
import {
  lineInView,
  nearbyEntries,
  snapIndex,
  visibleSnapEntry,
  type IndexEntry,
} from './snap-index';
import { objectSnapEnabled, type SnapCandidate, type SnapOptions } from './snap-types';
import { coincides, snapRadius, SNAP_RETENTION_RADIUS, withinSnapRay } from './snap-tolerances';

const extensionAngleFloor = Math.sin((4 * Math.PI) / 180);
const extensionCapturePx = 8;
const extensionReachPx = 300;
const extensionReachMm = 96;

/** A nearby hit on a carrier must also be within the snap radius of each carrier separately. */
export function extensionIntersections(
  doc: GeometryDocument,
  viewId: string,
  pointer: Vec2,
  pixelsPerMm: number,
  options: SnapOptions,
): SnapCandidate[] {
  if (!objectSnapEnabled(options, 'intersection')) return [];
  const radius = Math.min(snapRadius(pixelsPerMm, options), extensionCapturePx / pixelsPerMm);
  const reach = Math.min(extensionReachMm, extensionReachPx / pixelsPerMm);
  const entries = snapIndex(doc, viewId).entries;
  const transfer = miterNearPointer(entries, pointer, radius, options);
  const foreign = transfer ? transferBoundaryEntries(doc, viewId, options) : [];
  const aligned = [...entries, ...foreign].flatMap((entry) => {
    if (entry.shape.kind !== 'line' || !visibleSnapEntry(entry, options)) return [];
    const line = entry.shape.line;
    const direction = unit(line.d);
    const delta = sub(pointer, line.a);
    if (
      !length(direction) ||
      Math.abs(cross(delta, direction)) > radius ||
      (line.finite && distance(pointer, foot(pointer, line)) > reach + radius) ||
      (entry.ray && dot(delta, direction) < -radius)
    )
      return [];
    const transferOnly =
      entry.entity && entry.entity.viewId !== viewId && entry.entity.scope !== 'SHEET';
    return [{ entry, line, direction, transferOnly }];
  });
  const limit = 64;
  if (aligned.length > limit)
    aligned.sort(
      (a, b) => distance(pointer, foot(pointer, a.line)) - distance(pointer, foot(pointer, b.line)),
    );
  const result: SnapCandidate[] = [];
  for (const [i, a] of aligned.slice(0, limit).entries())
    for (const b of aligned.slice(i + 1, limit)) {
      if ((a.transferOnly && b.entry !== transfer) || (b.transferOnly && a.entry !== transfer))
        continue;
      if (
        (!a.line.finite && !b.line.finite) ||
        Math.abs(cross(a.direction, b.direction)) < extensionAngleFloor
      )
        continue;
      const [hit] = shapeIntersections(
        { kind: 'line', line: { ...a.line, finite: false } },
        { kind: 'line', line: { ...b.line, finite: false } },
      );
      if (!hit || !withinSnapRay(a.entry.ray, hit.a) || !withinSnapRay(b.entry.ray, hit.b))
        continue;
      const gap = distance(pointer, hit.position);
      if (gap > radius) continue;
      const tracks = (
        [
          [a, hit.a],
          [b, hit.b],
        ] as const
      ).flatMap(([source, t]) => {
        if (containsLineParameter(source.line, t)) return [];
        const point = t < 0 ? source.line.a : add(source.line.a, source.line.d);
        return [{ point, direction: unit(sub(hit.position, point)) }];
      });
      if (!tracks.length || tracks.some(({ point }) => distance(point, hit.position) > reach))
        continue;
      const sources = [a.entry, b.entry];
      const axis = sources.find((entry) => !entry.entity);
      result.push({
        id: `EXTENSION_INTERSECTION:${sources
          .map(({ ref }) => referenceKey(ref))
          .sort()
          .join(',')}`,
        kind: 'INTERSECTION',
        composite: 'extension',
        label: axis ? `延长线交点 · ${axis.name}` : '延长线交点',
        position: hit.position,
        distance: gap,
        positionOnly: true,
        entityIds: sources.flatMap(({ entity }) => (entity ? [entity.id] : [])),
        reference: axis?.ref,
        tracks,
      });
    }
  return result;
}

export function geometricIntersections(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  radius: number,
  options: SnapOptions,
): SnapCandidate[] {
  if (!objectSnapEnabled(options, 'intersection')) return [];
  const reach = radius * SNAP_RETENTION_RADIUS;
  const near = nearbyEntries(doc, viewId, p, reach, options).filter(
    (e) => e.shape.kind === 'line' || distance(nearestOnShape(e.shape, p).position, p) <= reach,
  );
  const result: SnapCandidate[] = [];
  for (let i = 0; i < near.length; i++)
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i],
        b = near[j];
      if (!a.entity && !b.entity) continue; // 基准轴之间的公共原点单独捕捉。
      const straight = a.shape.kind === 'line' && b.shape.kind === 'line';
      const native = straight && a.entity?.viewId === viewId && b.entity?.viewId === viewId;
      const refs = [a.ref, b.ref].sort((x, y) => referenceKey(x).localeCompare(referenceKey(y)));
      let hits;
      try {
        hits = shapeIntersections(a.shape, b.shape);
      } catch {
        continue;
      } // 重叠无法确定唯一落点。
      for (const h of hits) {
        if (!withinSnapRay(a.ray, h.a) || !withinSnapRay(b.ray, h.b)) continue;
        const id =
          'INTERSECTION:' +
          refs.map(referenceKey).join(',') +
          (straight ? '' : ':' + h.position.x.toFixed(7) + ',' + h.position.y.toFixed(7));
        const d = distance(p, h.position);
        if (d > radius * (options.previous?.id === id ? SNAP_RETENTION_RADIUS : 1)) continue;
        result.push({
          id,
          label: '交点 · ' + a.name + ' / ' + b.name,
          position: h.position,
          kind: 'INTERSECTION',
          distance: d,
          entityIds: refs.flatMap((r) => (r.kind === 'entity' ? [r.entityId] : [])),
          ...(straight && !native ? { references: refs } : {}),
          ...(!straight ? { positionOnly: true } : {}),
        });
      }
    }
  result.push(...transferIntersections(doc, viewId, p, radius, options));
  return result
    .sort((a, b) => a.distance - b.distance || (a.id ?? '').localeCompare(b.id ?? ''))
    .filter((c, i, all) => !all.some((v, index) => index < i && coincides(v.position, c.position)));
}
function miterNearPointer(
  entries: readonly IndexEntry[],
  p: Vec2,
  radius: number,
  options: SnapOptions,
) {
  if (options.axes === false) return;
  return entries.find(
    ({ ref, shape }) =>
      ref.kind === 'baseAxis' &&
      ref.axisId === 'MITER_45' &&
      shape.kind === 'line' &&
      distance(p, foot(p, shape.line)) <= radius &&
      dot(sub(p, shape.line.a), unit(shape.line.d)) >= -radius,
  );
}

/** Edges in the neighbouring projection can also meet the transfer ray on the sheet. */
type TransferEntry = IndexEntry & { entity: GeometryEntity };

function transferBoundaryEntries(
  doc: GeometryDocument,
  viewId: string,
  options: SnapOptions,
): TransferEntry[] {
  return doc.entities.flatMap((entity): TransferEntry[] => {
    if (
      entity.viewId === viewId ||
      entity.scope === 'SHEET' ||
      (entity.kind !== 'segment' && entity.kind !== 'line') ||
      options.hiddenLayers?.includes(entity.layerId) ||
      options.exclude?.includes(entity.id)
    )
      return [];
    return [
      {
        entity,
        ref: { kind: 'entity', entityId: entity.id },
        ray: false,
        name: entity.kind === 'segment' ? '线段' : '辅助线',
        shape: {
          kind: 'line',
          line: lineInView(doc, lineGeometry(doc, entity), entity.viewId, viewId),
        },
      },
    ];
  });
}

function transferIntersections(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  radius: number,
  options: SnapOptions,
): SnapCandidate[] {
  const axis = miterNearPointer(snapIndex(doc, viewId).entries, p, radius, options);
  if (!axis) return [];
  return transferBoundaryEntries(doc, viewId, options).flatMap((entry): SnapCandidate[] => {
    const [hit] = shapeIntersections(axis.shape, entry.shape);
    if (!hit || !withinSnapRay(axis.ray, hit.a) || distance(p, hit.position) > radius) return [];
    return [
      {
        id: `INTERSECTION:axis:MITER_45,${referenceKey(entry.ref)}`,
        kind: 'INTERSECTION',
        position: hit.position,
        positionOnly: true,
        label: '交点 · 45° 传宽线',
        distance: distance(p, hit.position),
        entityIds: [entry.entity.id],
      },
    ];
  });
}
