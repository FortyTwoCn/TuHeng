import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import {
  resolveReference,
  constructLine,
  adjustDirection,
  sheetToLocal,
  localToSheet,
  referenceDirection,
  targetFromKey,
  add,
  scale,
} from '@tuheng/geometry-core';
import type { EditorControls } from '../workspace/types';
import type { Hit } from '../viewport/interaction-controller';
import type { ConstructionSession } from '../workspace/session';

/** 悬停和按住移动使用同一个构造预览，真正创建由确认步骤处理。 */
export function constructionGuide(
  doc: GeometryDocument,
  draft: ConstructionSession,
  viewId: string,
  sheetPosition: Vec2,
) {
  if (draft.phase !== 'position' || !draft.reference) return;
  const from = sheetToLocal(doc, viewId, sheetPosition);
  const direction = referenceDirection(doc, viewId, draft.reference, draft.spec.directionMode);
  const { length } = draft.spec;
  return [sheetPosition, localToSheet(doc, viewId, add(from, scale(direction, length)))];
}

export function constructionClick(
  props: EditorControls,
  p: Vec2,
  target: Hit | undefined,
  frameId: string,
  setConstructionPreview: (preview: { revision: object; next: GeometryDocument }) => void,
) {
  const { document: doc, role } = props;
  const c = props.session.construction;
  if (!c) return false;
  if (c.phase === 'reference') {
    const reference = target ? targetFromKey(target.id) : undefined;
    if (!reference || !resolveReference(doc, reference).direction) throw Error('请选择参考线或轴');
    props.dispatch({
      type: 'patch',
      patch: {
        construction: { ...c, reference, phase: c.mode === 'create' ? 'position' : 'target' },
      },
    });
    props.report(c.mode === 'create' ? '选择通过点或空白位置' : '选择待修改答案线');
    return true;
  }
  if (c.phase === 'target') {
    const reference = c.reference!;
    if (!target || target.kind === 'reference') throw Error('请选择待修改的答案线');
    const next = adjustDirection(doc, target.id, reference, c.spec.directionMode, c.keep, role);
    setConstructionPreview({ revision: props.revision, next });
    props.dispatch({
      type: 'patch',
      patch: { construction: { ...c, targetId: target.id, phase: 'confirm' } },
    });
    props.report('检查方向预览，确认后提交一次；参考线保持不动');
    return true;
  }
  if (c.phase === 'position') {
    const e = doc.entities.find((e) => e.id === target?.id);
    if (e?.kind === 'point' && e.viewId !== frameId)
      throw Error('通过点与参考线不在同一投影面，请选择同面点或空白位置');
    const at = e?.kind === 'point' ? e.position : sheetToLocal(doc, frameId, p);
    setConstructionPreview({
      revision: props.revision,
      next: constructLine(
        doc,
        frameId,
        c.reference!,
        at,
        e?.kind === 'point' ? e.id : undefined,
        { ...c.spec, geometryExtent: 'segment', semanticStyle: 'visible' },
        role,
        { lineRole: props.lineRole, appearance: props.appearance },
      ),
    });
    props.dispatch({ type: 'patch', patch: { construction: { ...c, phase: 'confirm' } } });
    props.report('检查构造预览，确认后创建；可重新选择通过点');
    return true;
  }
  return true;
}
