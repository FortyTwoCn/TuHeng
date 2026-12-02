import { GeometryDocument, isSubmissionGeometry, type DrawingFields } from '@tuheng/contracts';
import { combineAnswer, hatchStrokes } from '@tuheng/geometry-core';
import { DomainError, ensure } from './policy';
export function validateAnswerGeometry(
  question: import('zod').infer<typeof DrawingFields>,
  input: unknown,
  draft = false,
) {
  if (input == null) return undefined;
  const stem = question.geometryDocument;
  ensure(stem || question.continueOnProblem === false, 'GEOMETRY_QUESTION_REQUIRED');
  try {
    const answer =
      question.continueOnProblem === false
        ? GeometryDocument.parse(input)
        : combineAnswer(GeometryDocument.parse(stem), input);
    if (question.continueOnProblem === false) {
      ensure(answer.editorType === question.studentEditorType, 'ANSWER_EDITOR_MISMATCH');
      ensure(
        (draft || answer.entities.length > 0) && answer.entities.every(isSubmissionGeometry),
        'INDEPENDENT_ANSWER_LAYER_REQUIRED',
      );
    }
    for (const entity of answer.entities)
      if (entity.kind === 'hatch' && entity.spans) hatchStrokes(answer, entity);
    return answer;
  } catch (error) {
    if (error instanceof Error && error.message === 'GEOMETRY_STEM_CHANGED')
      throw new DomainError('GEOMETRY_STEM_CHANGED', 403);
    throw error;
  }
}
