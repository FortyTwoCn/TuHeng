/* 分步命令状态机。失效基线与失败取点都不能改变正式文档。 */
import { createId, type GeometryDocument } from '@tuheng/contracts';
import { cadDefinition } from './cad-registry';
import type { CadSession } from './cad-session-types';
import type { CadEvent, CadStepResult } from './cad-events';
import { cadPrompt, needsSetup, startCadSession } from './cad-session-state';
import {
  effectiveSession,
  finishCadSetup,
  requiredPoints,
  updateCadParameters,
} from './cad-session-parameters';
import { acceptCadPick } from './cad-picking';
import { buildCadDocument } from './cad-build';
import { commitCadSession } from './cad-session-commit';
import { formatGeometryError } from '../../document/json-issues';
import { distance } from '../../vectors';

const progress = (session: CadSession): CadStepResult => ({ session, message: cadPrompt(session) });

function back(session: CadSession): CadStepResult {
  if (session.commandId === 'segment' && session.lineChain?.applied)
    return { ...progress(session), undoLine: true };
  if (session.points.length)
    return progress({
      ...session,
      prefix: createId(),
      points: session.points.slice(0, -1),
      pointIds: session.pointIds.slice(0, -1),
      rawPoints: session.rawPoints?.slice(0, -1),
      pointSnaps: session.pointSnaps?.slice(0, -1),
      phase: 'points',
    });
  if (session.ids.length)
    return progress({
      ...session,
      ids: session.hatchSpans ? [] : session.ids.slice(0, -1),
      hatchSpans: undefined,
      phase: session.commandId === 'angularDimension' ? 'points' : 'selection',
    });
  return progress(needsSetup(session.commandId) ? { ...session, phase: 'setup' } : session);
}

export function cadStep(
  session: CadSession,
  doc: GeometryDocument,
  event: CadEvent,
): CadStepResult {
  if (event.type === 'cancel') {
    if (
      !event.exit &&
      session.baseDocument === doc &&
      session.commandId === 'segment' &&
      session.points.length
    )
      return {
        session: {
          ...startCadSession('segment', doc, session.viewId, session.role),
          appearance: session.appearance,
        },
        message: '已结束当前线段，请指定新起点（再按 Esc 返回选择）',
      };
    return { session: null, message: '操作已取消' };
  }
  if (session.baseDocument !== doc) return { session: null, message: '图纸已更新，请重新开始命令' };

  try {
    const def = cadDefinition(session.commandId);
    if (event.type === 'parameters') return progress(updateCadParameters(session, event.values));
    if (session.phase === 'setup')
      return progress(event.type === 'confirm' ? finishCadSetup(session) : session);
    if (event.type === 'back') return back(session);

    let current = session;
    if (event.type === 'stamp') {
      if (
        session.commandId !== 'compass' ||
        !session.parameters.opening ||
        session.points.length !== 1
      )
        throw Error('请先确定圆规开度与落针中心');
      current = acceptCadPick(session, doc, { type: 'point', position: event.position });
    }
    if (event.type === 'confirm' && session.phase === 'selection') {
      if (!session.ids.length) throw Error('请先选择对象');
      if (def.selection !== 'region' && session.commandId !== 'erase')
        return progress({ ...session, phase: 'points' });
    } else if (event.type === 'point' || event.type === 'input') {
      if (session.phase === 'confirm') throw Error('请确认当前预览或退一步');
      current = acceptCadPick(session, doc, event);
      if (session.phase === 'selection') return progress(current);
      if (
        current.commandId === 'compass' &&
        !current.parameters.opening &&
        current.points.length === 2
      ) {
        const opening = distance(current.points[0], current.points[1]);
        if (opening < 1e-8) throw Error('开度须大于零');
        return progress({
          ...current,
          points: [],
          pointIds: [],
          rawPoints: undefined,
          pointSnaps: undefined,
          parameters: { ...current.parameters, opening: String(opening) },
        });
      }
      const ready = effectiveSession(current);
      if (ready.points.length < requiredPoints(ready) || current.commandId === 'spline')
        return progress(current);
      if (def.group === '修改' || current.commandId === 'compass') {
        buildCadDocument(ready, doc, true);
        return progress({ ...current, phase: 'confirm' });
      }
    }
    const effective = effectiveSession(current);
    if (event.type === 'confirm') {
      if (effective.commandId === 'point' && !effective.points.length)
        return { session: null, message: '点作图已完成' };
      if (effective.commandId === 'segment' && effective.points.length < 2)
        return { session: null, message: '连续线已完成' };
      if (
        (effective.commandId === 'trim' || effective.commandId === 'extend') &&
        !effective.points.length
      )
        return { session: null, message: def.name + '已完成' };
    }
    const stamping =
      effective.commandId === 'compass' &&
      effective.parameters.opening &&
      effective.points.length === 2;
    if (!stamping && effective.points.length < requiredPoints(effective))
      throw Error(cadPrompt(current));
    return commitCadSession(current, effective, doc);
  } catch (error) {
    return { session, message: formatGeometryError(error, '无法完成当前命令') };
  }
}
