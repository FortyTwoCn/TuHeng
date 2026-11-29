/* 图纸内复制先收集节点与依赖，再分配新标识并成批写入对应关系。 */
import { createId, type GeometryDocument, type GeometryEntity } from '@tuheng/contracts';
import { editable } from './document';
import { pointReferences } from './entity-coordinates';

export function copySelectionEntities(
  doc: GeometryDocument,
  ids: string[],
  role: 'teacher' | 'student',
) {
  if (ids.some((id) => !doc.entities.some((e) => e.id === id))) throw Error('所选参考对象不能复制');
  const targets = new Set(ids);
  for (const e of doc.entities.filter((e) => targets.has(e.id)))
    for (const id of pointReferences(e)) targets.add(id);
  if (
    doc.constraints.some(
      (c) =>
        c.mode === 'BINDING' &&
        targets.has(c.entityIds[0]) &&
        !c.entityIds.every((id) => targets.has(id)),
    )
  )
    throw Error('复制涉及外部绑定，请先处理绑定');
  const selected = doc.entities.filter((e) => targets.has(e.id));
  if (selected.some((e) => !editable(doc, e, role))) throw new Error('请仅复制可编辑对象');
  if (
    doc.referenceRelations?.some(
      (r) =>
        targets.has(r.targetId) &&
        r.mode === 'BINDING' &&
        (r.reference.kind !== 'entity' || !targets.has(r.reference.entityId)),
    )
  )
    throw Error('复制涉及外部绑定，请先解除绑定或同时选中参考对象');
  return selected;
}
export function appendSelectionCopies(
  d: GeometryDocument,
  doc: GeometryDocument,
  selected: GeometryEntity[],
  nextId = createId,
) {
  const mapping = new Map(selected.map((e) => [e.id, nextId()]));
  for (const original of selected) {
    const e = structuredClone(original);
    e.id = mapping.get(e.id)!;
    if (e.kind === 'segment') {
      e.startPoint = mapping.get(e.startPoint)!;
      e.endPoint = mapping.get(e.endPoint)!;
    }
    if (e.kind === 'circle' || e.kind === 'arc' || e.kind === 'ellipse')
      e.center = mapping.get(e.center)!;
    if (e.kind === 'dimension') e.referenceIds = e.referenceIds.map((id) => mapping.get(id) ?? id);
    if (e.kind === 'hatch') {
      e.loops = e.loops.map((loop) => loop.map((id) => mapping.get(id) ?? id));
      if (e.spans)
        e.spans = e.spans.map((ring) =>
          ring.map((span) => ({ ...span, entityId: mapping.get(span.entityId) ?? span.entityId })),
        );
    }
    if (e.kind === 'curve') e.pointIds = e.pointIds.map((id) => mapping.get(id)!);
    if (e.kind === 'line' && e.referenceEntityId)
      e.referenceEntityId = mapping.get(e.referenceEntityId) ?? e.referenceEntityId;
    if (e.kind === 'plane' && e.referencePlaneId)
      e.referencePlaneId = mapping.get(e.referencePlaneId) ?? e.referencePlaneId;
    d.entities.push(e);
  }
  for (const relation of doc.constraints.filter((r) => r.entityIds.every((id) => mapping.has(id))))
    d.constraints.push({
      ...relation,
      id: nextId(),
      entityIds: relation.entityIds.map((id) => mapping.get(id)!),
    });
  for (const r of doc.referenceRelations ?? [])
    if (mapping.has(r.targetId)) {
      d.referenceRelations ??= [];
      d.referenceRelations.push({
        ...r,
        id: nextId(),
        targetId: mapping.get(r.targetId)!,
        reference:
          r.reference.kind === 'entity'
            ? {
                kind: 'entity',
                entityId: mapping.get(r.reference.entityId) ?? r.reference.entityId,
              }
            : r.reference,
      });
    }
  for (const relation of doc.projectionGroups.filter((r) =>
    r.entityIds.every((id) => mapping.has(id)),
  ))
    d.projectionGroups.push({
      ...relation,
      id: nextId(),
      entityIds: relation.entityIds.map((id) => mapping.get(id)!),
    });
  return mapping;
}
