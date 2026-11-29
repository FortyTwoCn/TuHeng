/* 修剪、延伸和接角共用只读、绑定和下游依赖检查。 */
import { createId, type GeometryDocument, type GeometryEntity, type Vec2 } from '@tuheng/contracts';
import { editable } from '../document/document';
import type { CadRole } from './cad-transforms';

export const CUT_EPSILON = 1e-8;

export function editableCutTarget(doc: GeometryDocument, id: string, role: CadRole) {
  const e = doc.entities.find((v) => v.id === id);
  if (!e || !editable(doc, e, role)) throw Error('请选择可编辑的目标图元');
  if (
    doc.referenceRelations?.some((r) => r.targetId === id && r.mode === 'BINDING') ||
    doc.constraints.some((r) => r.entityIds[0] === id && r.mode === 'BINDING')
  )
    throw Error('目标图元受绑定控制，请先解除绑定');
  if (
    doc.auxiliarySystems?.some((s) => s.referenceEntityId === id) ||
    doc.entities.some((e) => e.kind === 'hatch' && e.loops.some((loop) => loop.includes(id)))
  )
    throw Error('该边界已用于换面轴或剖面线，请先处理依赖');
  return e;
}

export function addCutNode(d: GeometryDocument, source: GeometryEntity, position: Vec2) {
  const id = createId();
  d.entities.push({
    id,
    viewId: source.viewId,
    layerId: source.layerId,
    lineStyle: source.lineStyle,
    kind: 'point',
    name: '',
    position,
    spatial: null,
    labelVisible: false,
  });
  return id;
}
