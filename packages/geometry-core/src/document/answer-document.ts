import { isSubmissionGeometry, type EditorType, type GeometryDocument } from '@tuheng/contracts';
import { createDocument } from '../projections';
import { combineAnswer } from './document';

/** Both authoring and submission start with the same sheet and projection frames. */
export function initialAnswerDocument(
  stem: GeometryDocument | null | undefined,
  continueOnProblem: boolean,
  studentEditorType?: EditorType | null,
) {
  if (continueOnProblem) return stem ? structuredClone(stem) : undefined;
  return createDocument(studentEditorType ?? 'ISOMETRIC');
}

/** Replace the frozen part while preserving answer objects, student views and their references. */
export function synchronizeAnswerDocument(
  previous: GeometryDocument,
  next: GeometryDocument,
  answer?: GeometryDocument | null,
) {
  if (!answer?.entities.some(isSubmissionGeometry)) return null;
  if (previous.editorType !== next.editorType)
    throw Error('已有参考答案。请通过题目图形编辑器选项切换类型。');
  function merge<T extends { id: string }>(before: T[], after: T[], combined: T[]) {
    const oldIds = new Set(before.map((item) => item.id));
    return [...after, ...combined.filter((item) => !oldIds.has(item.id))];
  }
  return combineAnswer(next, {
    ...next,
    constructionAnimation:
      JSON.stringify(answer.constructionAnimation) ===
      JSON.stringify(previous.constructionAnimation)
        ? next.constructionAnimation
        : answer.constructionAnimation,
    entities: merge(previous.entities, next.entities, answer.entities),
    constraints: merge(previous.constraints, next.constraints, answer.constraints),
    views: merge(previous.views, next.views, answer.views),
    projectionGroups: merge(
      previous.projectionGroups,
      next.projectionGroups,
      answer.projectionGroups,
    ),
    auxiliarySystems: merge(
      previous.auxiliarySystems,
      next.auxiliarySystems,
      answer.auxiliarySystems,
    ),
    referenceRelations: merge(
      previous.referenceRelations ?? [],
      next.referenceRelations ?? [],
      answer.referenceRelations ?? [],
    ),
  });
}
