/* 独立动画文件与正式文档共用版本、大小和图元引用校验。 */
import {
  ConstructionAnimationDocument,
  GEOMETRY_DOCUMENT_VERSION,
  GeometryDocument,
  checkConstructionAnimationReferences,
  constructionReferenceFields,
} from '@tuheng/contracts';
import { formatJsonIssue, type JsonIssue } from '../document/json-issues';
import { upgradeGeometryDocument } from '../sheet';

export const CONSTRUCTION_ANIMATION_MAX_BYTES = 8_000_000;

export function normalizeConstructionAnimation(input: unknown, doc: GeometryDocument) {
  const result = ConstructionAnimationDocument.safeParse(input);
  if (!result.success)
    throw Error(
      result.error.issues
        .map((issue) => {
          const field = issue.path.reduce<unknown>(
            (value, key) =>
              value && typeof value === 'object' ? Reflect.get(value, key) : undefined,
            input,
          );
          const message =
            field === undefined && issue.code === 'invalid_value' ? '缺少必填字段' : undefined;
          return formatJsonIssue(message ? { ...issue, code: 'custom', message } : issue);
        })
        .join('；'),
    );
  const issues: JsonIssue[] = [];
  checkConstructionAnimationReferences(result.data, doc, (path, message) =>
    issues.push({ code: 'custom', path, message }),
  );
  if (issues.length) throw Error(issues.map(formatJsonIssue).join('；'));
  return result.data;
}

export function parseConstructionAnimationJson(rawText: string, doc: GeometryDocument) {
  if (new TextEncoder().encode(rawText).length > CONSTRUCTION_ANIMATION_MAX_BYTES)
    throw Error('$ 动画文件超过 8MB');
  let input: unknown;
  try {
    input = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('$ JSON 语法无效，请检查引号、逗号和括号');
  }
  if (
    input &&
    typeof input === 'object' &&
    'schemaVersion' in input &&
    input.schemaVersion === GEOMETRY_DOCUMENT_VERSION
  ) {
    if ('editorType' in input && input.editorType !== doc.editorType)
      throw Error('$.editorType 来源图纸类型与当前图纸不一致');
    if (!('constructionAnimation' in input))
      throw Error('$.constructionAnimation 来源图纸未包含分步动画');
    try {
      return normalizeConstructionAnimation(input.constructionAnimation, doc);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw Error(error.message.replace(/(^|；)\$/g, '$1$.constructionAnimation'));
    }
  }
  return normalizeConstructionAnimation(input, doc);
}

export function serializeConstructionAnimationJson(animation: ConstructionAnimationDocument) {
  return JSON.stringify(ConstructionAnimationDocument.parse(animation), null, 2) + '\n';
}

export function withConstructionAnimation(
  doc: GeometryDocument,
  animation?: ConstructionAnimationDocument,
) {
  const next = upgradeGeometryDocument(doc);
  if (animation) {
    next.schemaVersion = GEOMETRY_DOCUMENT_VERSION;
    next.constructionAnimation = normalizeConstructionAnimation(animation, next);
  } else delete next.constructionAnimation;
  return GeometryDocument.parse(next);
}

/** Geometry edits can remove referenced objects. Imports are always validated without pruning. */
export function retainConstructionAnimationReferences(doc: GeometryDocument) {
  const animation = doc.constructionAnimation;
  if (!animation) return;
  const ids = new Set(doc.entities.map((entity) => entity.id));
  const views = new Set(doc.views.map((view) => view.id));
  for (const step of animation.steps) {
    for (const field of constructionReferenceFields)
      if (step[field]) step[field] = step[field].filter((id) => ids.has(id));
    if (step.temporaryGuides)
      step.temporaryGuides = step.temporaryGuides.filter(
        (guide) => !guide.viewId || views.has(guide.viewId),
      );
  }
}
