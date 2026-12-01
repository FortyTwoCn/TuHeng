import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, cross, distance, length, scale, sub, unit } from '../vectors';
import { foot } from '../primitives/line-geometry';
import { conicParameter, nearestOnShape, type Conic } from '../primitives/parametric-geometry';
import { nearbyEntries, snapIndex, visibleSnapEntry } from './snap-index';
import { objectSnapEnabled } from './snap-types';
import { coincides, SNAP_DIRECTION_EPSILON } from './snap-tolerances';
import { localToSheet, sheetDeltaToLocal, sheetToLocal, viewTransform } from '../sheet';
import type { SnapCandidate, SnapOptions, SnapTrack } from './snap-types';

export interface TrackingBase {
  position: Vec2;
  direction?: Vec2;
  directions?: readonly Vec2[];
  sourceIds?: readonly string[];
  /** Coordinates are local to this view, or to the active view if omitted. */
  viewId?: string;
}

export function trackingBase(
  doc: GeometryDocument,
  viewId: string,
  candidate: SnapCandidate,
  options: SnapOptions = {},
): TrackingBase & { viewId: string } {
  const directions: Vec2[] = [];
  const sourceIds: string[] = [];
  for (const entry of snapIndex(doc, viewId).entries) {
    const { entity, shape } = entry;
    if (entity?.kind !== 'segment' || shape.kind !== 'line' || !visibleSnapEntry(entry, options))
      continue;
    const { a, d } = shape.line;
    const atEndpoint =
      candidate.kind === 'COINCIDENT' &&
      (coincides(candidate.position, a) || coincides(candidate.position, add(a, d)));
    if (!atEndpoint && !candidate.entityIds.includes(entity.id)) continue;
    sourceIds.push(entity.id);
    const direction = unit(d);
    if (
      length(direction) > 0 &&
      !directions.some((other) => Math.abs(cross(other, direction)) < SNAP_DIRECTION_EPSILON)
    )
      directions.push(direction);
  }
  return { viewId, position: candidate.position, direction: directions[0], directions, sourceIds };
}

/** 跨视图基点经局部 → 图纸 → 目标局部换算；方向只施加线性变换，去掉同轴重合导线。 */
export function trackingGuides(
  doc: GeometryDocument,
  viewId: string,
  bases: readonly TrackingBase[],
) {
  const anchors: Vec2[] = [];
  const guides: (SnapTrack & { label: string })[] = [];
  for (const base of bases) {
    const source = base.viewId && base.viewId !== viewId ? base.viewId : undefined;
    const point = source
      ? sheetToLocal(doc, viewId, localToSheet(doc, source, base.position))
      : base.position;
    anchors.push(point);
    const system = (doc.auxiliarySystems ?? []).find(
      (a) =>
        (a.retainedViewId === source && a.newViewId === viewId) ||
        (a.newViewId === source && a.retainedViewId === viewId),
    );
    const localAxis = doc.auxiliarySystems?.find((a) => a.newViewId === viewId);
    const directions = [
      ...(system && source
        ? [
            {
              direction: sheetDeltaToLocal(doc, source, system.positiveNormal),
              label: '换面对齐 · 垂直于 ' + system.name,
            },
          ]
        : []),
      {
        direction: { x: 1, y: 0 },
        label: !source && localAxis ? '平行于 ' + localAxis.name : '水平追踪',
      },
      {
        direction: { x: 0, y: 1 },
        label: !source && localAxis ? '垂直于 ' + localAxis.name : '垂直追踪',
      },
      ...(base.directions ?? (base.direction ? [base.direction] : [])).map((direction) => ({
        direction,
        label: '延长线追踪',
      })),
    ];
    const frame = source ? viewTransform(doc, source) : undefined;
    for (const { direction: delta, label } of directions) {
      const direction = unit(
        frame
          ? sheetDeltaToLocal(
              doc,
              viewId,
              add(scale(frame.xAxis, delta.x), scale(frame.yAxis, delta.y)),
            )
          : delta,
      );
      if (
        length(direction) < SNAP_DIRECTION_EPSILON ||
        guides.some(
          (g) =>
            Math.abs(cross(direction, g.direction)) < SNAP_DIRECTION_EPSILON &&
            Math.abs(cross(sub(point, g.point), g.direction)) < SNAP_DIRECTION_EPSILON,
        )
      )
        continue;
      guides.push({ point, direction, label });
    }
  }
  return { anchors, guides };
}

export function nearestDraftingCandidate(
  doc: GeometryDocument,
  viewId: string,
  pointer: Vec2,
  radius: number,
  options: SnapOptions,
  accepts: (q: Vec2) => boolean,
): SnapCandidate | undefined {
  if (!objectSnapEnabled(options, 'nearest')) return;
  let best: SnapCandidate | undefined;
  for (const entry of nearbyEntries(doc, viewId, pointer, radius, options)) {
    if (!entry.entity) continue;
    const q =
      entry.shape.kind === 'line'
        ? foot(pointer, entry.shape.line)
        : nearestOnShape(entry.shape, pointer).position;
    const gap = distance(q, pointer);
    if (gap <= radius && (!best || gap < best.distance) && accepts(q))
      best = {
        kind: 'NEAREST',
        position: q,
        positionOnly: true,
        distance: gap,
        entityIds: [entry.entity.id],
        label: '就近点 · ' + entry.name,
      };
  }
  return best;
}

type CircleEdge = { id: string; conic: Conic };
export function commonTangentCandidates(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  radius: number,
  options: SnapOptions,
): SnapCandidate[] {
  if (!objectSnapEnabled(options, 'tangent')) return [];
  const circles: CircleEdge[] = [];
  for (const e of snapIndex(doc, viewId).entries) {
    if (e.entity?.kind !== 'circle' && e.entity?.kind !== 'arc') continue;
    if (options.hiddenLayers?.includes(e.entity.layerId) || options.exclude?.includes(e.entity.id))
      continue;
    if (e.shape.kind === 'parametric' && e.shape.conic)
      circles.push({ id: e.entity.id, conic: e.shape.conic });
  }
  const nearby = circles.filter(({ conic: c }) => Math.abs(distance(p, c.center) - c.a) <= radius);
  const candidates: SnapCandidate[] = [];
  for (const first of nearby)
    for (const second of circles) {
      if (first.id === second.id) continue;
      const a = first.conic,
        b = second.conic;
      const delta = sub(b.center, a.center),
        span = length(delta);
      if (span <= 1e-8) continue;
      const axis = scale(delta, 1 / span),
        normal = { x: -axis.y, y: axis.x };
      for (const side of [1, -1]) {
        const along = (a.a - side * b.a) / span;
        if (Math.abs(along) >= 1 - 1e-10) continue;
        const away = Math.sqrt(1 - along ** 2);
        for (const sign of [1, -1]) {
          const n = add(scale(axis, along), scale(normal, sign * away));
          const q = add(a.center, scale(n, a.a)),
            other = add(b.center, scale(n, side * b.a));
          const gap = distance(p, q);
          if (
            gap > radius ||
            conicParameter(a, q) > 1 + 1e-8 ||
            conicParameter(b, other) > 1 + 1e-8
          )
            continue;
          candidates.push({
            kind: 'TANGENT',
            position: q,
            positionOnly: true,
            distance: gap,
            entityIds: [first.id, second.id],
            pairedTangent: { sourceId: second.id, contact: other },
            label: side === 1 ? '外公切首点' : '内公切首点',
          });
        }
      }
    }
  return candidates.sort((a, b) => a.distance - b.distance);
}
