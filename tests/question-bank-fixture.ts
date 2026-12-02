import { QuestionInput } from '@tuheng/contracts';
import { createDocument, addDrawing } from '@tuheng/geometry-core';
import { requestFixture } from './fixtures';

export const choice = {
  mode: 'SINGLE' as const,
  options: [
    { key: 'A', text: '主视图' },
    { key: 'B', text: '俯视图' },
  ],
  correctKeys: ['B'],
};
export const fill = {
  blanks: [
    { id: 'width', acceptedAnswers: ['0.3'], numericTolerance: 0.1 },
    { id: 'view', acceptedAnswers: ['Top', 'H'] },
    { id: 'axis', acceptedAnswers: ['X'], caseSensitive: true },
  ],
};
export function questionFields(overrides: Record<string, unknown> = {}) {
  const { question, rubric, reference } = requestFixture();
  return {
    title: question.title,
    content: question.content,
    chapter: '投影',
    knowledgeIds: ['point'],
    assetIds: [],
    rubric,
    reference,
    confirmed: true,
    ...overrides,
  };
}
export function objectiveVersion(
  payload:
    | typeof choice
    | typeof fill
    | { mode: 'MULTIPLE'; options: typeof choice.options; correctKeys: string[] },
) {
  return {
    ...QuestionInput.parse(
      questionFields({
        questionFormat: 'options' in payload ? 'CHOICE' : 'FILL_BLANK',
        objectivePayload: payload,
      }),
    ),
    id: 'v',
    questionId: 'q',
    version: 1,
    analysis: null,
    maxPoints: 100,
    createdAt: new Date(),
  };
}
export function drawingPair(independent = false) {
  const geometryDocument = addDrawing(
    createDocument('THREE_VIEW'),
    'segment',
    'view-0',
    [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ],
    'teacher',
  );
  const answerGeometryDocument = addDrawing(
    independent ? createDocument('ISOMETRIC') : geometryDocument,
    'segment',
    'view-0',
    [
      { x: 4, y: 3 },
      { x: 7, y: 9 },
    ],
    'student',
  );
  return {
    geometryDocument,
    answerGeometryDocument,
    continueOnProblem: !independent,
    studentEditorType: independent ? ('ISOMETRIC' as const) : null,
  };
}
