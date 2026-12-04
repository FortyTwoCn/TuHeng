import { z } from 'zod';
import { EditorType, GeometryDocument, isSubmissionGeometry } from './geometry';
import {
  ConstructionAnimationDocument,
  checkConstructionAnimationReferences,
} from './construction-animation';
import { assertUnchangedProblem } from './geometry-stem';
import { sanitizeQuestionSvg } from './question-svg';

export const QuestionFormat = z.enum(['CHOICE', 'FILL_BLANK', 'DRAWING']);
export type QuestionFormat = z.infer<typeof QuestionFormat>;
export const QuestionVisibility = z.enum(['PRIVATE', 'SCHOOL', 'PUBLIC']);
export type QuestionVisibility = z.infer<typeof QuestionVisibility>;
const identifier = z.string().trim().min(1).max(80);
const answerText = z.string().trim().min(1).max(2000);
const unique = (values: string[]) => new Set(values).size === values.length;

export const ChoicePayload = z
  .strictObject({
    mode: z.enum(['SINGLE', 'MULTIPLE']),
    options: z
      .array(z.strictObject({ key: identifier, text: answerText }))
      .min(2)
      .max(10)
      .refine((opts) => unique(opts.map((o) => o.key)), '选项键重复'),
    correctKeys: z.array(identifier).min(1).max(10),
  })
  .refine(
    ({ options, mode, correctKeys }) =>
      unique(correctKeys) &&
      (mode !== 'SINGLE' || correctKeys.length === 1) &&
      correctKeys.every((k) => options.some((o) => o.key === k)),
    '选项键或正确答案无效',
  );
export type ChoicePayload = z.infer<typeof ChoicePayload>;
export const FillBlankPayload = z
  .strictObject({
    blanks: z
      .array(
        z.strictObject({
          id: identifier.refine((id) => !['__proto__', 'constructor', 'prototype'].includes(id)),
          label: z.string().trim().max(200).optional(),
          acceptedAnswers: z.array(answerText).min(1).max(100),
          caseSensitive: z.boolean().optional(),
          numericTolerance: z.number().finite().nonnegative().nullish(),
        }),
      )
      .min(1)
      .max(20),
  })
  .refine((p) => unique(p.blanks.map((b) => b.id)), '填空 ID 重复');
export type FillBlankPayload = z.infer<typeof FillBlankPayload>;
export const ObjectivePayload = z.union([ChoicePayload, FillBlankPayload]);
// Editable versions can preserve unfinished rows. Formal versions use ObjectivePayload above.
export const PendingObjectivePayload = z.union([
  z.strictObject({
    mode: ChoicePayload.shape.mode,
    options: z
      .array(z.strictObject({ key: identifier, text: z.string().max(2000) }))
      .min(2)
      .max(10),
    correctKeys: z.array(identifier).max(10),
  }),
  z.strictObject({
    blanks: z
      .array(
        FillBlankPayload.shape.blanks.element.extend({
          acceptedAnswers: z.array(z.string().max(2000)).max(100),
        }),
      )
      .min(1)
      .max(20),
  }),
]);
export const ObjectiveAnswer = z.union([
  z.array(identifier).max(10).refine(unique),
  z.record(identifier, z.string().max(2000)).refine((v) => Object.keys(v).length <= 20),
]);
export type ObjectiveAnswer = z.infer<typeof ObjectiveAnswer>;
const lines = z.array(z.string().trim().min(1).max(4000)).max(200);
export const QuestionExplanation = z.strictObject({
  summary: z.string().trim().min(1).max(8000),
  steps: lines,
  keyPoints: lines.optional(),
  commonMistakes: lines.optional(),
  constructionAnimation: ConstructionAnimationDocument.nullish(),
});
export type QuestionExplanation = z.infer<typeof QuestionExplanation>;

export const DrawingFields = z.object({
  geometryDocument: GeometryDocument.nullish(),
  answerGeometryDocument: GeometryDocument.nullish(),
  continueOnProblem: z.boolean().default(true),
  studentEditorType: EditorType.nullish(),
});
export function validateDrawingFields(d: z.infer<typeof DrawingFields>, ctx: z.RefinementCtx) {
  const stem = d.geometryDocument,
    answer = d.answerGeometryDocument;
  const problemLayer = stem?.layers.find((l) => l.role === 'PROBLEM');
  if (stem?.entities.some((e) => e.layerId !== problemLayer?.id))
    ctx.addIssue({
      code: 'custom',
      path: ['geometryDocument'],
      message: '题干实体必须位于 PROBLEM 图层',
    });
  if (
    !d.continueOnProblem &&
    (!d.studentEditorType || (answer && answer.editorType !== d.studentEditorType))
  )
    ctx.addIssue({
      code: 'custom',
      path: ['studentEditorType'],
      message: '独立作图需要与标准答案匹配的编辑器',
    });
  if (!answer) return; // Historical CAD questions may have an image or text reference instead.
  if (
    !answer.entities.some(isSubmissionGeometry) ||
    (!d.continueOnProblem && !answer.entities.every(isSubmissionGeometry))
  )
    ctx.addIssue({
      code: 'custom',
      path: ['answerGeometryDocument'],
      message: '标准答案须有有效作答实体，独立图纸仅可包含 ANSWER 实体',
    });
  if (d.continueOnProblem) {
    try {
      if (!stem) throw new Error();
      assertUnchangedProblem(stem, answer);
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['answerGeometryDocument'],
        message: '答案图必须保留同一编辑器中的完整题目图层',
      });
    }
  }
}
const questionFields = z.object({
  questionFormat: QuestionFormat.default('DRAWING'),
  visibility: QuestionVisibility.default('PRIVATE'),
  objectivePayload: ObjectivePayload.nullish(),
  stemSvg: z
    .string()
    .transform((s, ctx) => {
      try {
        return sanitizeQuestionSvg(s).svg;
      } catch (e) {
        ctx.addIssue({ code: 'custom', message: (e as Error).message });
        return z.NEVER;
      }
    })
    .nullish(),
  ...DrawingFields.shape,
  explanation: QuestionExplanation.nullish(),
});
export const questionBankFields = questionFields.shape;
export function validateQuestionFields(q: z.infer<typeof questionFields>, ctx: z.RefinementCtx) {
  const animation = q.explanation?.constructionAnimation;
  if (q.questionFormat === 'DRAWING') {
    if (q.objectivePayload) ctx.addIssue({ code: 'custom', message: '作图题不能包含客观题答案' });
    validateDrawingFields(q, ctx);
    if (animation) {
      const doc = q.answerGeometryDocument ?? q.geometryDocument;
      if (!doc) ctx.addIssue({ code: 'custom', message: '分步动画需要关联图纸' });
      else
        checkConstructionAnimationReferences(animation, doc, (path, message) =>
          ctx.addIssue({
            code: 'custom',
            path: ['explanation', 'constructionAnimation', ...path],
            message,
          }),
        );
    }
  } else {
    const schema = q.questionFormat === 'CHOICE' ? ChoicePayload : FillBlankPayload;
    if (!schema.safeParse(q.objectivePayload).success)
      ctx.addIssue({
        code: 'custom',
        path: ['objectivePayload'],
        message: '客观题必须提供与题型相符的选项或填空答案',
      });
    if (
      q.geometryDocument ||
      q.answerGeometryDocument ||
      q.studentEditorType ||
      animation ||
      !q.continueOnProblem
    )
      ctx.addIssue({ code: 'custom', message: '客观题不支持 CAD 作图字段' });
  }
}
