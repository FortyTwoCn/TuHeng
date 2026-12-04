import { QuestionInput, type GeometryDocument } from '@tuheng/contracts';
import { createDocument, addDrawing, projectPoint, pointReferences } from '@tuheng/geometry-core';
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
  const answerGeometryDocument = independent
    ? addDrawing(
        createDocument('ISOMETRIC'),
        'circle',
        'view-0',
        [
          { x: 4, y: 3 },
          { x: 7, y: 9 },
        ],
        'student',
      )
    : completeLineProjections(geometryDocument);
  return {
    geometryDocument,
    answerGeometryDocument,
    continueOnProblem: !independent,
    studentEditorType: independent ? ('ISOMETRIC' as const) : null,
  };
}

/** Supply the other projections of each given line or isolated point in the teaching fixture. */
export function completeLineProjections(stem: GeometryDocument) {
  let doc = stem;
  const points = stem.entities.filter((e) => e.kind === 'point');
  const ends = new Set(stem.entities.flatMap(pointReferences));
  for (const e of stem.entities) {
    const source =
      e.kind === 'segment'
        ? [e.startPoint, e.endPoint].map((id) => points.find((p) => p.id === id)!)
        : e.kind === 'point' && !ends.has(e.id)
          ? [e]
          : [];
    if (!source.length) continue;
    const view = stem.views.find((v) => v.id === e.viewId)!;
    const xyz = source.map(({ position }, i) => {
      const p = { x: 35 + i * 8, y: 35 + i * 8, z: 35 + i * 8 };
      p[view.mapping[0]] = position.x * view.signs[0];
      p[view.mapping[1]] = position.y * view.signs[1];
      return p;
    });
    for (const target of stem.views.filter((v) => v.id !== view.id)) {
      const coords = xyz.map((p) => projectPoint(stem, p, target.id));
      const line =
        coords.length === 2 && (coords[0].x !== coords[1].x || coords[0].y !== coords[1].y);
      doc = addDrawing(doc, line ? 'segment' : 'point', target.id, coords, 'student');
    }
  }
  return doc;
}
