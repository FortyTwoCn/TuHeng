import { createId } from '@tuheng/contracts';
import type {
  GeometryDocument,
  GeometryTargetRef,
  ReferenceRelation,
  Vec2,
} from '@tuheng/contracts';
import { closestReference, resolveReference, referenceKey } from './references';
import { localToSheet, sheetToLocal, sheetDeltaToLocal } from './sheet';
import { add, scale, unit, distance, dot, cross } from './vectors';
import { lineGeometry } from './primitives/line-geometry';
import { boundaryShape, nearestOnShape } from './primitives/parametric-geometry';

export function referenceRelationName(doc: GeometryDocument, reference: GeometryTargetRef) {
  if (reference.kind === 'entity') {
    const e = doc.entities.find((item) => item.id === reference.entityId);
    if (e?.kind === 'circle' || e?.kind === 'arc' || e?.kind === 'ellipse' || e?.kind === 'curve')
      return { circle: '圆', arc: '圆弧', ellipse: '椭圆', curve: '样条' }[e.kind];
  }
  return resolveReference(doc, reference).name;
}

export function referenceRelationGeometry(doc: GeometryDocument, r: ReferenceRelation) {
  const e = doc.entities.find((e) => e.id === r.targetId);
  if (!e) throw Error('关系目标不存在');
  if (r.kind === 'POINT_ON_REFERENCE' && e.kind === 'point') {
    const sourceId = r.reference.kind === 'entity' ? r.reference.entityId : undefined;
    const source = sourceId && doc.entities.find((item) => item.id === sourceId);
    const shape = source && boundaryShape(doc, source);
    const p = localToSheet(doc, e.viewId, e.position);
    const next =
      r.mode === 'POSITION' && shape && shape.kind === 'parametric' && source
        ? localToSheet(
            doc,
            source.viewId,
            nearestOnShape(shape, sheetToLocal(doc, source.viewId, p)).position,
          )
        : closestReference(p, resolveReference(doc, r.reference));
    return {
      valid: distance(p, next) <= doc.settings.tolerance,
      pointId: e.id,
      position: sheetToLocal(doc, e.viewId, next),
    };
  }
  const ref = resolveReference(doc, r.reference);
  if (!ref.direction || e.kind !== 'segment') throw Error('方向关系需要线段或轴');
  const l = lineGeometry(doc, e),
    d = unit(sheetDeltaToLocal(doc, e.viewId, ref.direction));
  const direction = r.kind === 'PERPENDICULAR' ? { x: -d.y, y: d.x } : d;
  const orient = dot(l.d, direction) < 0 ? scale(direction, -1) : direction;
  const valid = Math.abs(cross(unit(l.d), orient)) < 0.001;
  return { valid, pointId: e.endPoint, position: add(l.a, scale(orient, Math.hypot(l.d.x, l.d.y))) };
}
export function writeReferenceRelation(
  doc: GeometryDocument,
  targetId: string,
  reference: GeometryTargetRef,
  kind: ReferenceRelation['kind'],
  mode: ReferenceRelation['mode'],
  source: ReferenceRelation['source'] = 'USER',
  replacePosition = true,
) {
  doc.referenceRelations ??= [];
  // A new explicit placement replaces the previous observation of the same kind, not unrelated bindings.
  doc.referenceRelations = doc.referenceRelations.filter(
    (r) =>
      !(
        r.targetId === targetId &&
        r.kind === kind &&
        r.mode === 'POSITION' &&
        (replacePosition || referenceKey(r.reference) === referenceKey(reference))
      ),
  );
  doc.referenceRelations.push({ id: createId(), targetId, reference, kind, mode, source });
}
export function applyReferenceResult(
  doc: GeometryDocument,
  result: ReturnType<typeof referenceRelationGeometry>,
) {
  const p = doc.entities.find((e) => e.id === result.pointId);
  if (p?.kind === 'point') {
    if (p.lineStyle.startsWith('PROBLEM')) throw Error('绑定不能移动题干');
    p.position = result.position;
    p.spatial = null;
  }
}
export function referenceDependencyIds(
  doc: GeometryDocument,
  reference: GeometryTargetRef,
): string[] {
  if (reference.kind !== 'entity') return [];
  const e = doc.entities.find((e) => e.id === reference.entityId);
  return e?.kind === 'segment' ? [e.id, e.startPoint, e.endPoint] : [reference.entityId];
}
export function referenceDirection(
  doc: GeometryDocument,
  viewId: string,
  reference: GeometryTargetRef,
  mode: 'PARALLEL' | 'PERPENDICULAR',
): Vec2 {
  const ref = resolveReference(doc, reference);
  if (!ref.direction) throw Error('请选择线或轴作为参考');
  const e =
    reference.kind === 'entity' ? doc.entities.find((e) => e.id === reference.entityId) : undefined;
  if (e && e.viewId !== viewId) throw Error('方向关系不能跨投影框架');
  const d = sheetDeltaToLocal(doc, viewId, ref.direction);
  return unit(mode === 'PARALLEL' ? d : { x: -d.y, y: d.x });
}
