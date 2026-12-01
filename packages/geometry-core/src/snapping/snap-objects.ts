/* 枚举当前视图的端点、曲线特征和线段方向。捕捉排序在所有来源汇总后一次完成。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, distance, dot, scale, sub, unit } from '../vectors';
import { foot } from '../primitives/line-geometry';
import { curvedSnapPositions, directionalEndpoint, tangentAtCircleOrigin } from './snap-curves';
import { nearbyEntries, snapIndex, visibleSnapEntry } from './snap-index';
import { SNAP_POSITION_EPSILON, SNAP_RETENTION_RADIUS } from './snap-tolerances';
import { objectSnapEnabled, type OfferSnap, type SnapGuide, type SnapOptions } from './snap-types';

const implicitSourceRadiusPx = 28;
const implicitDirectionDegrees = 2.5;

export function offerObjectSnaps(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  cssPixelsPerMm: number,
  threshold: number,
  origin: Vec2 | undefined,
  options: SnapOptions,
  push: OfferSnap,
) {
  const index = snapIndex(doc, viewId);
  const entities = doc.entities.filter(
    (e) =>
      e.viewId === viewId &&
      !options.exclude?.includes(e.id) &&
      !options.hiddenLayers?.includes(e.layerId),
  );
  if (objectSnapEnabled(options, 'endpoint'))
    for (const e of entities)
      if (
        e.kind === 'point' &&
        (!index.centerPoints.has(e.id) || index.endpoints.has(e.id) || e.labelVisible)
      )
        push(e.position, [e.id], 'COINCIDENT', undefined, e.name ? '端点 · ' + e.name : '端点');
  for (const entry of nearbyEntries(doc, viewId, p, threshold * SNAP_RETENTION_RADIUS, options)) {
    const e = entry.entity;
    if (!e) continue;
    for (const c of curvedSnapPositions(entry, p, origin, options))
      push(c.position, [e.id], c.kind, undefined, c.label, true, c.guide);
    if (entry.shape.kind !== 'line') continue;
    const a = entry.shape.line;
    if (objectSnapEnabled(options, 'perpendicular') && (origin || options.objectTypes)) {
      const from = origin ?? p,
        t = dot(sub(from, a.a), a.d) / dot(a.d, a.d);
      if (!a.finite || (t >= 0 && t <= 1)) {
        const contact = add(a.a, scale(a.d, t));
        const guide =
          options.lineRelations && origin
            ? {
                kind: 'perpendicular' as const,
                sourceId: e.id,
                origin: a.a,
                contact,
                direction: unit(a.d),
              }
            : undefined;
        if (!guide || !origin || distance(contact, origin) > SNAP_POSITION_EPSILON)
          push(contact, [e.id], 'FOOT', undefined, '垂足 · ' + entry.name, true, guide);
      }
    }
    if (!options.objectTypes)
      push(foot(p, a), [e.id], 'POINT_ON_LINE', undefined, '线上点', e.viewId !== viewId);
    if (a.finite && objectSnapEnabled(options, 'midpoint'))
      push(add(a.a, scale(a.d, 0.5)), [e.id], 'MIDPOINT', undefined, '中点');
  }
  if (
    origin &&
    options.lineRelations &&
    options.direction !== false &&
    objectSnapEnabled(options, 'tangent')
  ) {
    for (const entry of nearbyEntries(doc, viewId, origin, 1e-8, options)) {
      const guide = tangentAtCircleOrigin(entry, origin);
      if (!guide) continue;
      const end = directionalEndpoint(
        origin,
        p,
        guide.direction,
        cssPixelsPerMm,
        options.previous?.guide?.sourceId === guide.sourceId &&
          options.previous.guide.kind === 'tangent',
      );
      if (end)
        push(end, [guide.sourceId], 'TANGENT', undefined, '沿切线 · ' + entry.name, true, guide);
    }
  }
  if (origin && options.direction !== false && options.objects !== false) {
    for (const entry of index.entries) {
      const { entity: e, shape } = entry;
      if (!e || shape.kind !== 'line' || !visibleSnapEntry(entry, options)) continue;
      const a = shape.line;
      const connected =
        e.kind === 'segment' && distance(origin, foot(origin, a)) < SNAP_POSITION_EPSILON;
      if (
        !connected &&
        !options.trackedSourceIds?.has(e.id) &&
        distance(p, foot(p, a)) * cssPixelsPerMm > implicitSourceRadiusPx
      )
        continue;
      for (const kind of ['PARALLEL', 'PERPENDICULAR'] as const) {
        if (
          options.lineRelations &&
          kind === 'PERPENDICULAR' &&
          !objectSnapEnabled(options, 'perpendicular')
        )
          continue;
        const sourceDirection = unit(a.d);
        const direction =
          kind === 'PARALLEL' ? sourceDirection : { x: -sourceDirection.y, y: sourceDirection.x };
        const end =
          options.lineRelations || !connected
            ? directionalEndpoint(
                origin,
                p,
                direction,
                cssPixelsPerMm,
                options.previous?.guide?.sourceId === e.id &&
                  options.previous.guide.kind ===
                    (kind === 'PARALLEL' ? 'parallel' : 'perpendicular'),
                connected ? undefined : implicitDirectionDegrees,
              )
            : add(origin, scale(direction, dot(sub(p, origin), direction)));
        if (!end) continue;
        const guide: SnapGuide | undefined = options.lineRelations
          ? {
              kind: kind === 'PARALLEL' ? 'parallel' : 'perpendicular',
              sourceId: e.id,
              origin: a.a,
              contact: foot(origin, kind === 'PERPENDICULAR' ? { ...a, finite: false } : a),
              direction: sourceDirection,
              ...(!connected ? { implicit: true } : {}),
            }
          : undefined;
        push(
          end,
          [e.id],
          kind,
          undefined,
          kind === 'PARALLEL' ? '平行方向' : '垂直方向',
          e.viewId !== viewId,
          guide,
        );
      }
    }
  }
}
