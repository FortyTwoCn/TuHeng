/* 文档事务验证冻结题干、引用和衍生状态。任何正式变更先在副本上校验。 */
import {
  businessLayerRole,
  GEOMETRY_DOCUMENT_VERSION,
  GeometryDocument,
} from '@tuheng/contracts';
import { upgradeGeometryDocument } from '../sheet';
import { evaluateDependencies } from '../dependencies';
import { retainConstructionAnimationReferences } from '../animation/construction-animation';
import { isGeometryEditable as editable } from '../drafting-styles';

export { isGeometryEditable as editable } from '../drafting-styles';
export function combineAnswer(stem: GeometryDocument, input: unknown): GeometryDocument {
  stem = GeometryDocument.parse(stem);
  const answer = GeometryDocument.parse(input);
  if (answer.schemaVersion !== 'tuheng.geometry/1.0.0') {
    stem = upgradeGeometryDocument(stem);
    // 在副本上重新校验派生状态。提交校验保留学生的实际坐标，即使绑定尚未满足。
    evaluateDependencies(stem, { resolveBindings: false });
    evaluateDependencies(answer, { resolveBindings: false });
  }
  for (const key of [
    'editorType',
    'layers',
    'projectionConfig',
    'coordinateSystem',
    'units',
    'sheet',
  ] as const) {
    if (JSON.stringify(answer[key]) !== JSON.stringify(stem[key]))
      throw new Error('GEOMETRY_STEM_CHANGED');
  }
  for (const key of ['views', 'auxiliarySystems'] as const) {
    const originals = stem[key] ?? [],
      values = answer[key] ?? [];
    for (const original of originals)
      if (JSON.stringify(values.find((v) => v.id === original.id)) !== JSON.stringify(original))
        throw new Error('GEOMETRY_STEM_CHANGED');
  }
  const extraAxes = (answer.auxiliarySystems ?? []).filter(
    (a) => !(stem.auxiliarySystems ?? []).some((b) => b.id === a.id),
  );
  if (
    extraAxes.some((a) => a.owner !== 'STUDENT' || a.locked) ||
    (extraAxes.length && !stem.sheet?.allowAuxiliaryViews)
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const extraViews = answer.views.filter((v) => !stem.views.some((w) => w.id === v.id));
  if (
    extraViews.length !== extraAxes.length ||
    extraViews.some((v) => !extraAxes.some((a) => a.newViewId === v.id))
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const locked = stem.entities;
  for (const relation of stem.referenceRelations ?? [])
    if (
      JSON.stringify(answer.referenceRelations?.find((r) => r.id === relation.id)) !==
      JSON.stringify(relation)
    )
      throw new Error('GEOMETRY_STEM_CHANGED');
  for (const entity of locked) {
    if (JSON.stringify(answer.entities.find((e) => e.id === entity.id)) !== JSON.stringify(entity))
      throw new Error('GEOMETRY_STEM_CHANGED');
  }
  const ids = new Set(locked.map((e) => e.id));
  if (
    answer.referenceRelations?.some(
      (r) => ids.has(r.targetId) && !stem.referenceRelations?.some((p) => p.id === r.id),
    )
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const studentLayers = new Set(
    answer.layers
      .filter((l) => businessLayerRole(l.role) === 'ANSWER' || l.role === 'CONSTRUCTION')
      .map((l) => l.id),
  );
  if (answer.entities.some((e) => !ids.has(e.id) && !studentLayers.has(e.layerId)))
    throw new Error('GEOMETRY_STEM_CHANGED');
  for (const key of ['constraints', 'projectionGroups'] as const)
    for (const relation of stem[key]) {
      if (
        JSON.stringify(answer[key].find((r) => r.id === relation.id)) !== JSON.stringify(relation)
      )
        throw new Error('GEOMETRY_STEM_CHANGED');
    }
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
  doc = upgradeGeometryDocument(doc);
  const draft = structuredClone(doc);
  draft.schemaVersion = GEOMETRY_DOCUMENT_VERSION;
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
        .filter((l) => ['PROBLEM', 'AI_CORRECTION'].includes(businessLayerRole(l.role) ?? ''))
        .map((l) => l.id),
    );
    const frozenIds = new Set(doc.entities.filter((e) => !editable(doc, e, role)).map((e) => e.id));
    if (next.entities.some((e) => frozenLayers.has(e.layerId) && !frozenIds.has(e.id)))
      throw Error('学生只能编辑作答线');
  }
  return next;
}
