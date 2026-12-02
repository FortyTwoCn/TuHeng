import { z } from 'zod';
import { EditorType, GeometryDocument } from './geometry';
import {
  ChoicePayload,
  FillBlankPayload,
  QuestionFormat,
  DrawingFields,
  validateDrawingFields,
  QuestionExplanation,
} from './question-bank';
import { ConstructionAnimationDocument } from './construction-animation';

const id = z.string().trim().min(1).max(200);
const text = {
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(12000),
};
const scope = { schoolId: id.nullish() };
const photos = { questionAssetId: id, answerAssetId: id.optional() };
export const QuestionAICommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('image-to-svg'), ...scope, questionAssetId: id }),
  z.strictObject({ action: z.literal('photo-analyze'), ...scope, ...photos }),
  z
    .strictObject({
      action: z.literal('photo-geometry'),
      ...scope,
      ...photos,
      editorType: EditorType,
      continueOnProblem: z.boolean().default(true),
      studentEditorType: EditorType.nullish(),
    })
    .refine((q) => q.continueOnProblem || !!q.studentEditorType, '独立作答需要指定编辑器'),
  z
    .strictObject({
      action: z.literal('explain'),
      ...scope,
      ...text,
      questionFormat: z.enum(['CHOICE', 'FILL_BLANK']),
      objectivePayload: z.union([ChoicePayload, FillBlankPayload]),
    })
    .refine(
      (q) =>
        q.questionFormat === 'CHOICE'
          ? 'options' in q.objectivePayload
          : 'blanks' in q.objectivePayload,
      '题型与答案不一致',
    ),
  z
    .strictObject({
      action: z.literal('animation'),
      ...scope,
      ...text,
      ...DrawingFields.shape,
      geometryDocument: GeometryDocument,
      answerGeometryDocument: GeometryDocument,
    })
    .superRefine(validateDrawingFields),
]);
export type QuestionAICommand = z.infer<typeof QuestionAICommand>;
export const questionAITask = {
  'image-to-svg': 'question.image_to_svg',
  explain: 'question.explain',
  animation: 'question.animation',
  'photo-analyze': 'question.analyze',
  'photo-geometry': 'question.extract_geometry',
} as const;
// A photo can contain legible options or blanks without a legible answer key.
const recognizedChoice = z
  .strictObject({
    ...ChoicePayload.shape,
    correctKeys: z.union([ChoicePayload.shape.correctKeys, z.tuple([])]).nullable(),
  })
  .refine((p) => !p.correctKeys?.length || ChoicePayload.safeParse(p).success);
const blankFields = FillBlankPayload.shape.blanks.element.shape;
const recognizedBlanks = z
  .strictObject({
    blanks: z
      .array(
        z.strictObject({
          ...blankFields,
          acceptedAnswers: z
            .union([blankFields.acceptedAnswers, z.array(z.string().trim().length(0)).max(1)])
            .nullable(),
        }),
      )
      .min(1)
      .max(20),
  })
  .refine(({ blanks }) => new Set(blanks.map((b) => b.id)).size === blanks.length);
export const PhotoAnalysis = z
  .strictObject({
    ...text,
    questionFormat: QuestionFormat,
    objectivePayload: z.union([recognizedChoice, recognizedBlanks]).nullable(),
    chapter: z.string().trim().max(200).nullable(),
    knowledgeIds: z.array(id).max(20),
    suggestedKnowledge: z.array(z.string().trim().min(1).max(200)).max(20),
    hasIllustration: z.boolean(),
    editorType: EditorType.nullable(),
    studentEditorType: EditorType.nullable(),
    continueOnProblem: z.boolean().nullable(),
  })
  .superRefine((q, ctx) => {
    if (
      q.objectivePayload &&
      !(
        (q.questionFormat === 'CHOICE' && 'options' in q.objectivePayload) ||
        (q.questionFormat === 'FILL_BLANK' && 'blanks' in q.objectivePayload)
      )
    )
      ctx.addIssue({ code: 'custom', message: '识别的答案与题型不符' });
    if (
      q.questionFormat === 'DRAWING' &&
      (!q.editorType ||
        q.continueOnProblem === null ||
        (q.continueOnProblem === false && !q.studentEditorType))
    )
      ctx.addIssue({ code: 'custom', message: '缺少作图模式或编辑器' });
  });
export const SvgResponse = z.strictObject({ svg: z.string().max(204800) });
export const ObjectiveExplanation = QuestionExplanation.omit({
  constructionAnimation: true,
}).extend({ steps: QuestionExplanation.shape.steps.min(1) });
export const AnimatedExplanation = QuestionExplanation.extend({
  constructionAnimation: ConstructionAnimationDocument,
});
export const QuestionDrawingPair = z.strictObject({
  geometryDocument: GeometryDocument,
  answerGeometryDocument: GeometryDocument,
});
export const PhotoDrawingResult = QuestionDrawingPair.extend({
  answerGeometryDocument: GeometryDocument.nullable(),
});
