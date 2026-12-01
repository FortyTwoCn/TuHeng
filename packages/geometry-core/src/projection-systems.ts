import { createId } from '@tuheng/contracts';
import type { GeometryDocument, ProjectionAxis, Vec2 } from '@tuheng/contracts';
import { add, sub, scale, unit } from './vectors';
import { lineGeometry } from './primitives/line-geometry';
import { transact } from './document/document';
import { localToSheet, upgradeGeometryDocument, viewTransform } from './sheet';
import { resolveReference } from './references';
import { projectionFamily } from './projection-coordinates';
export { changedPlaneProjection } from './projection-coordinates';
export interface AxisConstruction {
  name: string;
  viewName: string;
  retainedViewId: string;
  replacedViewId: string;
  parentId: string | null;
  method: ProjectionAxis['method'];
  referenceEntityId: string | null;
  referenceAxis?: ProjectionAxis['referenceAxis'];
  anchor: Vec2;
  through: Vec2;
  side: 1 | -1;
}
export function suggestAxisNames(doc: GeometryDocument, replacedViewId: string) {
  const systems = doc.auxiliarySystems ?? [];
  const prefix = projectionFamily(doc, replacedViewId);
  let n = 1;
  while (systems.some((a) => a.name === 'X' + n) || doc.views.some((v) => v.name === prefix + n))
    n++;
  return { name: 'X' + n, viewName: prefix + n };
}
export function renameProjectionAxis(
  doc: GeometryDocument,
  id: string,
  name: string,
  viewName: string,
  role: 'teacher' | 'student',
) {
  const axis = doc.auxiliarySystems?.find((a) => a.id === id);
  if (
    !axis ||
    (role === 'student' &&
      (axis.owner !== 'STUDENT' || axis.locked || !doc.sheet?.allowAuxiliaryViews))
  )
    throw new Error('题干轴只读');
  return transact(
    doc,
    (d) => {
      d.auxiliarySystems!.find((a) => a.id === id)!.name = name;
      d.views.find((v) => v.id === axis.newViewId)!.name = viewName;
    },
    role,
  );
}
export function axisDirection(
  doc: GeometryDocument,
  spec: Pick<
    AxisConstruction,
    'method' | 'referenceEntityId' | 'referenceAxis' | 'anchor' | 'through'
  >,
): Vec2 {
  if (spec.method === 'FREE') return unit(sub(spec.through, spec.anchor));
  if (spec.referenceAxis) {
    const d = resolveReference(doc, spec.referenceAxis).direction!;
    return unit(spec.method === 'PARALLEL' ? d : { x: -d.y, y: d.x });
  }
  const e = doc.entities.find((e) => e.id === spec.referenceEntityId);
  if (!e || !['segment', 'line'].includes(e.kind)) throw new Error('请选择保留面中的参考线');
  const l = lineGeometry(doc, e),
    a = localToSheet(doc, e.viewId, l.a),
    b = localToSheet(doc, e.viewId, add(l.a, l.d)),
    d = sub(b, a);
  return unit(spec.method === 'PARALLEL' ? d : { x: -d.y, y: d.x });
}
export const unfoldNormal = (t: Vec2, side: 1 | -1) => ({
  x: -t.y * side || 0,
  y: t.x * side || 0,
});
export const previousAxis = (
  parent: ProjectionAxis,
  replaced: string,
): ProjectionAxis['oldAxis'] => ({
  anchor: parent.anchor,
  tangent: parent.tangent,
  positiveNormal:
    replaced === parent.newViewId ? parent.positiveNormal : scale(parent.positiveNormal, -1),
});
export function addProjectionAxis(
  input: GeometryDocument,
  spec: AxisConstruction,
  role: 'teacher' | 'student',
) {
  const doc = upgradeGeometryDocument(input);
  if (role === 'student' && !doc.sheet?.allowAuxiliaryViews)
    throw new Error('本题不允许新增换面轴');
  const tangent = axisDirection(doc, spec),
    positiveNormal = unfoldNormal(tangent, spec.side);
  const parent = doc.auxiliarySystems?.find((a) => a.id === spec.parentId);
  let oldAxis: ProjectionAxis['oldAxis'];
  if (parent) {
    oldAxis = previousAxis(parent, spec.replacedViewId);
  } else {
    const retained = doc.views.find((v) => v.id === spec.retainedViewId)!,
      replaced = doc.views.find((v) => v.id === spec.replacedViewId)!;
    const common = retained.mapping.find((a) => replaced.mapping.includes(a));
    if (!common || common === 'y') throw new Error('基准换面请选择 V/H 或 V/W 投影系');
    const index = replaced.mapping.indexOf(common),
      f = viewTransform(doc, replaced.id);
    oldAxis = {
      anchor: f.origin,
      tangent: scale(index === 0 ? f.xAxis : f.yAxis, replaced.signs[index]),
      positiveNormal: scale(index === 0 ? f.yAxis : f.xAxis, replaced.signs[index === 0 ? 1 : 0]),
    };
  }
  return transact(
    doc,
    (d) => {
      const id = createId(),
        newViewId = createId();
      d.auxiliarySystems!.push({
        id,
        version: 1,
        name: spec.name,
        owner: role === 'teacher' ? 'TEACHER' : 'STUDENT',
        locked: role === 'teacher',
        parentId: spec.parentId,
        retainedViewId: spec.retainedViewId,
        replacedViewId: spec.replacedViewId,
        newViewId,
        anchor: spec.anchor,
        tangent,
        side: spec.side,
        positiveNormal,
        oldAxis,
        method: spec.method,
        referenceEntityId: spec.referenceEntityId,
        ...(spec.referenceAxis ? { referenceAxis: spec.referenceAxis } : {}),
      });
      d.views.push({
        id: newViewId,
        name: spec.viewName,
        mapping: ['x', 'z'],
        signs: [1, 1],
        transform: { origin: spec.anchor, xAxis: tangent, yAxis: positiveNormal },
      });
    },
    role,
  );
}
export function deleteProjectionAxis(
  doc: GeometryDocument,
  id: string,
  role: 'teacher' | 'student',
) {
  const axis = doc.auxiliarySystems?.find((a) => a.id === id);
  if (!axis) throw new Error('轴不存在');
  if (
    role === 'student' &&
    (axis.owner !== 'STUDENT' || axis.locked || !doc.sheet?.allowAuxiliaryViews)
  )
    throw new Error('题干轴只读');
  const dependents = (doc.auxiliarySystems ?? []).filter(
    (a) =>
      a.parentId === id ||
      (a.referenceAxis?.kind === 'projectionAxis' && a.referenceAxis.systemId === id),
  );
  const objects = doc.entities.filter((e) => e.viewId === axis.newViewId);
  if (
    doc.referenceRelations?.some(
      (r) => r.reference.kind === 'projectionAxis' && r.reference.systemId === id,
    )
  )
    throw new Error('此轴被作图关系依赖，请先解除关系');
  if (dependents.length || objects.length)
    throw new Error(
      `此轴被 ${dependents.length} 个换面和 ${objects.length} 个对象依赖，请先处理依赖`,
    );
  return transact(
    doc,
    (d) => {
      d.auxiliarySystems = d.auxiliarySystems!.filter((a) => a.id !== id);
      d.views = d.views.filter((v) => v.id !== axis.newViewId);
    },
    role,
  );
}
