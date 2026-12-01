/* 取点时确定框架与可引用对象，保留已接受取点的原始位置和吸附信息。 */
import { lineStyleRole, type GeometryDocument, type Vec2 } from '@tuheng/contracts';
import type { CadEvent } from './cad-events';
import { cadDefinition } from './cad-registry';
import type { CadSession } from './cad-session-types';
import { cadInputPosition } from './cad-session-parameters';
import { supportedSelection } from './cad-session-state';
import { faceEntityIds, hatchFaceAt } from '../cad-faces';
import { engineeringPlacement } from '../engineering-parameters';
import { boundaryShape, nearestOnShape } from '../../primitives/parametric-geometry';
import { editable } from '../../document/document';
import { distance } from '../../vectors';
import { localToSheet, sheetToLocal } from '../../sheet';
import { checkedLineRole } from '../../drafting-styles';

export function pickCadPosition(
  s: CadSession,
  doc: GeometryDocument,
  position: Vec2,
  entityId?: string,
  viewId = s.viewId,
  hiddenLayers: readonly string[] = [],
): CadSession {
  const def = cadDefinition(s.commandId);
  const first = !s.points.length && !s.ids.length;
  const frame = first ? viewId : s.viewId;
  const local =
    frame === viewId ? position : sheetToLocal(doc, frame, localToSheet(doc, viewId, position));
  const entity = entityId ? doc.entities.find((e) => e.id === entityId) : undefined;
  if (
    s.commandId === 'angularDimension' &&
    !s.points.length &&
    s.ids.length < 2 &&
    (s.parameters.angularMethod !== '三点' || s.ids.length > 0)
  ) {
    if ((entity?.kind === 'segment' || entity?.kind === 'line') && entity.viewId === frame) {
      if (s.ids.includes(entity.id)) throw Error('请选择另一条直线');
      if (checkedLineRole(s.role, s.lineRole) === 'PROBLEM' && lineStyleRole(entity.lineStyle) !== 'PROBLEM')
        throw Error('题干标注不能引用答案层');
      return { ...s, viewId: frame, ids: [...s.ids, entity.id] };
    }
    if (s.ids.length || s.parameters.angularMethod === '两条线') throw Error('请点击同框架的直线');
  }
  if (s.phase === 'selection') {
    if (def.selection === 'region' && !entity) {
      const hatchSpans = hatchFaceAt(doc, frame, local, hiddenLayers);
      return {
        ...s,
        viewId: frame,
        ids: faceEntityIds(hatchSpans.flat()),
        hatchSpans,
        phase: 'confirm',
      };
    }
    if (!entity || !supportedSelection(entity, def.selection))
      throw Error('请点选当前命令支持的对象');
    if (def.selection === 'objects' && !editable(doc, entity, s.role)) throw Error('对象只读');
    if (def.selection !== 'objects' && s.ids.length && entity.viewId !== s.viewId)
      throw Error('参考对象须属同一投影框架');
    return {
      ...s,
      viewId: first ? entity.viewId : s.viewId,
      ids: s.ids.includes(entity.id)
        ? s.ids.filter((id) => id !== entity.id)
        : [...s.ids, entity.id],
      phase: def.selection === 'radial' ? 'points' : 'selection',
    };
  }
  if (
    engineeringPlacement(s.commandId) &&
    !s.points.length &&
    entity &&
    s.parameters.leader !== '直接放置'
  ) {
    const shape = entity.viewId === frame ? boundaryShape(doc, entity) : undefined;
    if (shape || (entity.kind === 'dimension' && entity.viewId === frame))
      return {
        ...s,
        viewId: frame,
        points: [shape ? nearestOnShape(shape, local).position : local],
        pointIds: [entity.id],
      };
  }
  if (
    (def.selection === 'corner' || def.selection === 'boundaries') &&
    !(s.commandId === 'trim' && (!entity || (s.points.length && !s.pointIds[0]))) &&
    (!entity ||
      entity.viewId !== frame ||
      !supportedSelection(entity, def.selection) ||
      !editable(doc, entity, s.role))
  )
    throw Error('请选择同框架的可编辑目标线或曲线');
  if (def.selection === 'corner' && s.ids.length && entity && !s.ids.includes(entity.id))
    throw Error('请点击预选线段的一侧');
  if (s.commandId === 'connect' && (entity?.kind !== 'point' || entity.viewId !== frame))
    throw Error('请选择同一投影面中的已有节点');
  return {
    ...s,
    viewId: frame,
    ...(s.commandId === 'trim' ? { hiddenLayers } : {}),
    points: [
      ...s.points,
      s.commandId === 'connect' && entity?.kind === 'point' ? entity.position : local,
    ],
    pointIds: [
      ...s.pointIds,
      entity?.viewId === frame && !engineeringPlacement(s.commandId) ? entity.id : undefined,
    ],
  };
}

export function acceptCadPick(
  session: CadSession,
  doc: GeometryDocument,
  event: Extract<CadEvent, { type: 'point' | 'input' }>,
): CadSession {
  const current =
    event.type === 'input'
      ? pickCadPosition(session, doc, cadInputPosition(session, event.value))
      : pickCadPosition(
          session,
          doc,
          event.position,
          event.entityId,
          event.viewId,
          event.hiddenLayers,
        );
  const accepted = current.points.at(-1);
  if (!accepted || current.points.length === session.points.length) return current;

  // 引用选择可以只增加 ID。附属数组只在真实取点时增加，与 points 下标保持一致。
  let rawPoints = session.rawPoints && [...session.rawPoints, accepted];
  if (
    event.type === 'point' &&
    event.rawPosition &&
    distance(event.position, event.rawPosition) > 1e-8
  ) {
    const frame = event.viewId ?? current.viewId;
    const raw =
      frame === current.viewId
        ? event.rawPosition
        : sheetToLocal(doc, current.viewId, localToSheet(doc, frame, event.rawPosition));
    rawPoints = [...(session.rawPoints ?? session.points), raw];
  }
  return {
    ...current,
    rawPoints,
    pointSnaps: [
      ...(session.pointSnaps ?? session.points.map(() => undefined)),
      event.type === 'point' ? event.snap : undefined,
    ],
  };
}
