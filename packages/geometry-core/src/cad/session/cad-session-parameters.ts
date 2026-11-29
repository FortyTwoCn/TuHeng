/* 数值草稿在这里解析成有效取点。预览和正式提交使用同一推导，原始会话仍可回退。 */
import { createId, type Vec2 } from '@tuheng/contracts';
import { cadLength, cadNumber, cadPolygonSides, cadText, parseCadCoordinate } from '../cad-input';
import { cadDefinition } from './cad-registry';
import type { CadSession } from './cad-session-types';
import type { DraftingSnapOptions } from '../../snapping/composite-snapping';
import { engineeringPlacement } from '../engineering-parameters';
import { add, distance } from '../../vectors';
import { arcPoint } from '../../math';

export function cadDraftingOptions(session: CadSession, lockOrtho: boolean): DraftingSnapOptions {
  if (session.phase !== 'points') return {};
  const { commandId, points } = session;
  const origin = commandId === 'arc' || commandId === 'ellipse' ? points[0] : points.at(-1);
  const straight = commandId === 'segment' || commandId === 'line';
  const needsSpan =
    straight ||
    ['circle', 'arc', 'arc3', 'ellipse', 'polygon', 'spline', 'direction', 'compass'].includes(
      commandId,
    ) ||
    (points.length === 1 && ['linearDimension', 'alignedDimension'].includes(commandId));
  return {
    origins: origin ? [origin] : [],
    ortho:
      !!origin &&
      ((commandId === 'ellipse' && points.length === 1) ||
        (lockOrtho && !['rectangle', 'trim', 'extend', 'fillet', 'chamfer'].includes(commandId))),
    acceptsPoint:
      origin && commandId === 'rectangle'
        ? (p) => Math.abs(p.x - origin.x) >= 1e-8 && Math.abs(p.y - origin.y) >= 1e-8
        : origin && needsSpan
          ? (p) => distance(p, origin) >= 1e-8
          : undefined,
    equalLength: commandId === 'segment',
    commonTangent: straight && !origin,
    pairedTangent: straight && origin ? session.pointSnaps?.[0]?.pairedTangent : undefined,
  };
}

export function effectiveSession(s: CadSession): CadSession {
  const p = s.parameters,
    [a, b] = s.points;
  if (!a) return s;
  let points = s.points;
  if (s.commandId === 'segment' && p.length?.trim())
    points = [a, arcPoint(a, cadLength(p.length, '长度'), cadNumber(p.angle, '角度', '°'))];
  if (s.commandId === 'rectangle' && (p.width?.trim() || p.height?.trim())) {
    const w = cadNumber(p.width, '矩形宽度', 'mm'),
      h = cadNumber(p.height, '矩形高度', 'mm');
    if (!w || !h) throw Error('宽、高必须非零');
    points = [a, add(a, { x: w, y: h })];
  }
  if (s.commandId === 'circle' && p.radius?.trim())
    points = [a, arcPoint(a, cadLength(p.radius, '半径'), 0)];
  if (s.commandId === 'polygon' && p.radius?.trim())
    points = [a, arcPoint(a, cadLength(p.radius, '半径'), cadNumber(p.angle, '方向', '°'))];
  if (s.commandId === 'ellipse' && p.majorRadius?.trim() && p.minorRadius?.trim()) {
    const theta = cadNumber(p.angle, '方向', '°');
    points = [
      a,
      arcPoint(a, cadLength(p.majorRadius, '长半轴'), theta),
      arcPoint(a, cadLength(p.minorRadius, '短半轴'), theta + 90),
    ];
  }
  if (s.commandId === 'rotate' && p.angle?.trim() && !b) cadNumber(p.angle, '角度', '°');
  return points === s.points ? s : { ...s, points };
}
export function requiredPoints(s: CadSession) {
  if (engineeringPlacement(s.commandId))
    return s.pointIds[0] && s.parameters.leader !== '直接放置' ? 2 : 1;
  switch (s.commandId) {
    case 'erase':
    case 'clear':
    case 'hatch':
      return 0;
    case 'spline':
      return 2;
    case 'angularDimension':
      return s.ids.length === 2 ? 1 : 4;
    case 'direction':
      return s.parameters.angle?.trim() ? 1 : 2;
    case 'compass':
      return s.parameters.opening?.trim() ? 3 : 5;
    case 'rotate':
      return s.parameters.angle?.trim() ? 1 : 2;
    case 'trim':
      return s.points.length > 0 && !s.pointIds[0] ? 2 : 1;
    default:
      return cadDefinition(s.commandId).steps.length;
  }
}

export function updateCadParameters(
  session: CadSession,
  values: Record<string, string>,
): CadSession {
  const fields = cadDefinition(session.commandId).fields;
  for (const [key, value] of Object.entries(values)) {
    const field = fields.find((entry) => entry.key === key);
    if (!field || (field.options && !field.options.includes(value))) throw Error('参数或选项无效');
  }
  const parameters = { ...session.parameters, ...values };
  if (session.commandId === 'compass' && !session.parameters.opening && values.opening?.trim()) {
    cadLength(values.opening, '开度');
    return {
      ...session,
      parameters,
      points: [],
      pointIds: [],
      rawPoints: undefined,
      pointSnaps: undefined,
      prefix: createId(),
    };
  }
  return { ...session, parameters };
}

export function finishCadSetup(session: CadSession): CadSession {
  if (session.commandId === 'text') {
    cadText(session.parameters.content);
    cadLength(session.parameters.size, '字高');
  } else cadPolygonSides(session.parameters.sides);
  return { ...session, phase: 'points' };
}

export function cadInputPosition(session: CadSession, value: string): Vec2 {
  const anchor = session.points.at(-1);
  if (value.includes(',') || value.includes('，') || /^[@＠]/.test(value.trim()))
    return parseCadCoordinate(value, anchor);
  if (!anchor) throw Error('请先确定一个起点，或输入 u,v 坐标');
  return arcPoint(
    anchor,
    cadLength(value, '距离'),
    cadNumber(session.parameters.angle || '0', '角度', '°'),
  );
}
