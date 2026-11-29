/* CAD 会话的初值和提示。所有取点都以会话锁定的投影框架为准。 */
import { createId, type GeometryDocument, type GeometryEntity } from '@tuheng/contracts';
import { cadDefinition } from './cad-registry';
import type { CadSession } from './cad-session-types';
import { editable } from '../../document/document';
import { engineeringPlacement } from '../engineering-parameters';

export const needsSetup = (id: string) => id === 'text' || id === 'polygon';

export function supportedSelection(
  e: GeometryEntity,
  mode: ReturnType<typeof cadDefinition>['selection'],
) {
  switch (mode) {
    case 'objects':
      return e.kind !== 'plane';
    case 'region':
      return e.kind === 'circle' || e.kind === 'ellipse' || e.kind === 'segment';
    case 'radial':
      return e.kind === 'circle' || e.kind === 'arc';
    case 'corner':
      return e.kind === 'segment';
    case 'boundaries':
      return ['segment', 'line', 'circle', 'arc', 'ellipse', 'curve'].includes(e.kind);
    default:
      return false;
  }
}
export function startCadSession(
  command: string,
  doc: GeometryDocument,
  viewId: string,
  role: CadSession['role'],
  selectedIds: string[] = [],
): CadSession {
  if (!doc.views.some((v) => v.id === viewId)) throw Error('投影视图不存在');
  const def = cadDefinition(command);
  const selection = doc.entities.filter(
    (e) => selectedIds.includes(e.id) && supportedSelection(e, def.selection),
  );
  const ids = selection.map((e) => e.id);
  if (def.selection === 'objects' && ids.length !== new Set(selectedIds).size)
    throw Error('选集包含不可变换的投影轴或参考对象，请调整选择');
  if (def.selection === 'radial' && ids.length > 1) ids.splice(0);
  if (def.selection === 'objects' && selection.some((e) => !editable(doc, e, role)))
    throw Error('选集包含只读对象');
  const phase =
    def.selection === 'region' ||
    (['objects', 'boundaries', 'radial'].includes(def.selection) && !ids.length)
      ? 'selection'
      : 'points';
  const id = createId();
  return {
    id,
    commandId: def.id,
    baseDocument: doc,
    viewId: selection[0]?.viewId ?? viewId,
    role,
    prefix: id,
    points: [],
    pointIds: [],
    ids,
    parameters: Object.fromEntries(def.fields.map((f) => [f.key, f.defaultValue])),
    phase: needsSetup(def.id) ? 'setup' : def.id === 'erase' && ids.length ? 'confirm' : phase,
  };
}

export function cadPrompt(s: CadSession) {
  const def = cadDefinition(s.commandId);
  if (s.phase === 'setup')
    return s.commandId === 'text' ? '输入文字后在图纸上定位' : '输入边数后在图纸上构造';
  if (s.phase === 'confirm') return '检查预览，确认或退一步';
  if (s.phase === 'selection') {
    if (def.selection === 'radial') return '选择被标注的圆或圆弧';
    return (
      (def.selection === 'region'
        ? '选择闭合外边界与孔的边界'
        : def.selection === 'boundaries'
          ? '选择修剪或延伸的边界'
          : '选择待编辑对象') +
      '，再点确认（已选 ' +
      s.ids.length +
      ' 个）'
    );
  }
  const i =
    s.commandId === 'compass' && s.parameters.opening ? 2 + s.points.length : s.points.length;
  if (s.commandId === 'angularDimension' && !s.points.length) {
    if (s.ids.length === 2) return '点击要标的角区，可标相邻补角';
    if (s.ids.length) return '点击第二条直线';
  }
  if (engineeringPlacement(s.commandId) && s.points.length && s.pointIds[0])
    return '定位引线和标注文字';
  if (s.commandId === 'trim' && s.points.length === 1 && !s.pointIds[0]) return '选择框切的另一角';
  return def.steps[Math.min(i, def.steps.length - 1)];
}
