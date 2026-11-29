/* 移动、删除和清空以图元引用为边界，操作完后统一保留独立节点。 */
import { GeometryDocument, type Vec2 } from '@tuheng/contracts';
import { editable, transact } from './document';
import { add } from '../vectors';
import { pointReferences } from './entity-coordinates';
import { spatialTranslation } from '../projections';
import { retainConstructionAnimationReferences } from '../animation/construction-animation';

export function moveEntities(
  doc: GeometryDocument,
  ids: string[],
  delta: Vec2,
  role: 'teacher' | 'student',
) {
  const targets = new Set(ids);
  for (const e of doc.entities.filter((e) => targets.has(e.id)))
    for (const id of pointReferences(e)) targets.add(id);
  return transact(
    doc,
    (d) => {
      for (const e of d.entities.filter((e) => targets.has(e.id))) {
        if (!editable(doc, e, role)) throw new Error('移动涉及只读题干点');
        if (
          e.kind === 'dimension' ||
          e.kind === 'text' ||
          e.kind === 'symbol' ||
          e.kind === 'engineeringAnnotation'
        )
          e.position = add(e.position, delta);
        if (e.kind === 'engineeringAnnotation' && e.leader) e.leader = add(e.leader, delta);
        if (e.kind === 'symbol' && e.labelPosition) e.labelPosition = add(e.labelPosition, delta);
        if (e.kind === 'hatch') e.origin = add(e.origin, delta);
        if (e.kind === 'point') {
          e.position = add(e.position, delta);
          e.spatial = null;
        }
        if (e.kind === 'line') e.anchor = add(e.anchor, delta);
        if (e.kind === 'polyline') e.points = e.points.map((p) => add(p, delta));
        if (e.kind === 'plane') {
          const shift = spatialTranslation(doc, e.viewId, delta);
          e.origin = { x: e.origin.x + shift.x, y: e.origin.y + shift.y, z: e.origin.z + shift.z };
        }
        if ('samples' in e && e.samples)
          e.samples = e.samples.map((p) => ({ ...add(p, delta), pressure: p.pressure }));
      }
    },
    role,
  );
}
export function deletionSet(doc: GeometryDocument, ids: string[], role: 'teacher' | 'student') {
  if (doc.auxiliarySystems?.some((a) => ids.includes(a.referenceEntityId ?? '')))
    throw new Error('参考线被换面轴依赖，请先处理该轴');
  const removed = new Set(ids);
  let added = true;
  while (added) {
    added = false;
    for (const e of doc.entities)
      if (
        !removed.has(e.id) &&
        (pointReferences(e).some((id) => removed.has(id)) ||
          (e.kind === 'dimension' && e.referenceIds.some((id) => removed.has(id))) ||
          (e.kind === 'hatch' && e.loops.some((loop) => loop.some((id) => removed.has(id)))))
      ) {
        removed.add(e.id);
        added = true;
      }
  }
  if (
    doc.auxiliarySystems?.some((a) => removed.has(a.referenceEntityId ?? '')) ||
    doc.entities.some(
      (e) =>
        !removed.has(e.id) &&
        ((e.kind === 'line' && removed.has(e.referenceEntityId ?? '')) ||
          (e.kind === 'plane' && removed.has(e.referencePlaneId ?? ''))),
    ) ||
    doc.constraints.some(
      (c) =>
        c.mode === 'BINDING' &&
        !removed.has(c.entityIds[0]) &&
        c.entityIds.some((id) => removed.has(id)),
    )
  )
    throw Error('仍有对象依赖该参考，请先处理绑定');
  if (doc.entities.some((e) => removed.has(e.id) && !editable(doc, e, role)))
    throw new Error('题干对象只读');
  if (
    doc.referenceRelations?.some(
      (r) =>
        !removed.has(r.targetId) &&
        r.reference.kind === 'entity' &&
        removed.has(r.reference.entityId),
    )
  )
    throw new Error('参考对象被关系依赖，请先解除关系');
  return removed;
}
export function deleteEntities(doc: GeometryDocument, ids: string[], role: 'teacher' | 'student') {
  const removed = deletionSet(doc, ids, role);
  return transact(doc, (draft) => removeEntities(draft, removed, role), role);
}

function removeEntities(
  draft: GeometryDocument,
  removed: ReadonlySet<string>,
  role: 'teacher' | 'student',
) {
  const possibleOrphans = new Set(
    draft.entities.filter((e) => removed.has(e.id)).flatMap((e) => pointReferences(e)),
  );
  draft.entities = draft.entities.filter((e) => !removed.has(e.id));
  draft.constraints = draft.constraints.filter((r) => r.entityIds.every((id) => !removed.has(id)));
  if (draft.referenceRelations)
    draft.referenceRelations = draft.referenceRelations.filter((r) => !removed.has(r.targetId));
  draft.projectionGroups = draft.projectionGroups.filter((r) =>
    r.entityIds.every((id) => !removed.has(id)),
  );
  removeUnusedControlPoints(draft, possibleOrphans, role);
}

/** 清除与当前编辑权限相符的图形，保留依赖中的换面参考与题干。 */
export function clearEditable(
  doc: GeometryDocument,
  role: 'teacher' | 'student',
  { preserveSurvivors = false } = {},
) {
  const keep = new Set<string>(
    doc.auxiliarySystems?.flatMap((a) => (a.referenceEntityId ? [a.referenceEntityId] : [])) ?? [],
  );
  const entities = new Map(doc.entities.map((e) => [e.id, e]));
  for (const e of doc.entities) if (e.kind === 'plane' || !editable(doc, e, role)) keep.add(e.id);
  for (const id of keep) {
    const e = entities.get(id);
    if (e) for (const p of pointReferences(e)) keep.add(p);
  }
  const toRemove = doc.entities.filter((e) => !keep.has(e.id)).map((e) => e.id);
  if (!preserveSurvivors) return deleteEntities(doc, toRemove, role);

  // 文件导入保留现有节点、关系状态和换面轴的原始值。引用校验与普通清空共用。
  const removed = deletionSet(doc, toRemove, role);
  const draft = structuredClone(doc);
  removeEntities(draft, removed, role);
  retainConstructionAnimationReferences(draft);
  return GeometryDocument.parse(draft);
}
/** Never remove labelled, protected or independently referenced points with their former owner. */
export function removeUnusedControlPoints(
  doc: GeometryDocument,
  candidates: ReadonlySet<string>,
  role: 'teacher' | 'student',
) {
  if (!candidates.size) return;
  const retained = new Set<string>();
  for (const e of doc.entities) {
    for (const id of pointReferences(e)) retained.add(id);
    if (e.kind === 'dimension') for (const id of e.referenceIds) retained.add(id);
  }
  for (const relation of [...doc.constraints, ...doc.projectionGroups])
    for (const id of relation.entityIds) retained.add(id);
  for (const r of doc.referenceRelations ?? []) {
    retained.add(r.targetId);
    if (r.reference.kind === 'entity') retained.add(r.reference.entityId);
  }
  doc.entities = doc.entities.filter(
    (e) =>
      e.kind !== 'point' ||
      !candidates.has(e.id) ||
      retained.has(e.id) ||
      e.labelVisible ||
      !editable(doc, e, role),
  );
}
