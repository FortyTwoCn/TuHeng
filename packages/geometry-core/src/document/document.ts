/* 文档事务验证冻结题干、引用和衍生状态。任何正式变更先在副本上校验。 */
import { assertUnchangedProblem, GeometryDocument } from '@tuheng/contracts';
import { evaluateDependencies } from '../dependencies';
import { retainConstructionAnimationReferences } from '../animation/construction-animation';
import { isGeometryEditable as editable } from '../drafting-styles';

export { isGeometryEditable as editable } from '../drafting-styles';
export function combineAnswer(stem: GeometryDocument, input: unknown): GeometryDocument {
  stem = GeometryDocument.parse(stem);
  const answer = GeometryDocument.parse(input);
  // 在副本上重新校验派生状态。提交校验保留学生的实际坐标，即使绑定尚未满足。
  evaluateDependencies(stem, { resolveBindings: false });
  evaluateDependencies(answer, { resolveBindings: false });
  assertUnchangedProblem(stem, answer);
  const locked = stem.entities;
  const ids = new Set(locked.map((e) => e.id));
  return GeometryDocument.parse({
    ...answer,
    entities: [...locked, ...answer.entities.filter((e) => !ids.has(e.id))],
  });
}
export function transact(
  doc: GeometryDocument,
  change: (draft: GeometryDocument) => void,
  role: 'teacher' | 'student' = 'teacher',
) {
  doc = GeometryDocument.parse(doc);
  const draft = structuredClone(doc);
  const animation = draft.constructionAnimation;
  change(draft);
  if (animation && animation === draft.constructionAnimation)
    retainConstructionAnimationReferences(draft);
  evaluateDependencies(draft);
  const next = GeometryDocument.parse(draft);
  if (role === 'student') {
    for (const entity of doc.entities.filter((e) => !editable(doc, e, role))) {
      if (JSON.stringify(next.entities.find((e) => e.id === entity.id)) !== JSON.stringify(entity))
        throw new Error('题干对象只读');
    }
    const frozenLayers = new Set(
      next.layers
        .filter((l) => l.role !== 'ANSWER')
        .map((l) => l.id),
    );
    const frozenIds = new Set(doc.entities.filter((e) => !editable(doc, e, role)).map((e) => e.id));
    if (next.entities.some((e) => frozenLayers.has(e.layerId) && !frozenIds.has(e.id)))
      throw Error('学生只能编辑作答线');
  }
  return next;
}
