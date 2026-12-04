import {
  createId,
  isSubmissionGeometry,
  type ChoicePayload,
  type FillBlankPayload,
  type QuestionInput,
  type QuestionFormat,
  type QuestionVisibility,
  type Rubric,
} from '@tuheng/contracts';
import { createDocument } from '@tuheng/geometry-core';
import type { UploadedAsset } from '../Uploader';

export const formats = {
  CHOICE: '选择题',
  FILL_BLANK: '填空题',
  DRAWING: '作图题',
} satisfies Record<QuestionFormat, string>;
export const scopes = {
  PUBLIC: '共有题库',
  SCHOOL: '学校题库',
  PRIVATE: '私有题库',
} satisfies Record<QuestionVisibility, string>;
export type Taxonomy = {
  chapters: { id: string; title: string }[];
  knowledgePoints: { id: string; title: string; chapter: string; chapterId?: string | null }[];
};
export type Attachments = { stem: UploadedAsset[]; reference: UploadedAsset[] };
export type Draft = QuestionInput;
export type Update = (patch: Partial<Draft>) => void;
export type Objective = ChoicePayload | FillBlankPayload;
export type StudentObjective =
  | Pick<ChoicePayload, 'mode' | 'options'>
  | { blanks: Pick<FillBlankPayload['blanks'][number], 'id' | 'label'>[] };
export function studentFields(
  payload: StudentObjective | null | undefined,
): StudentObjective | undefined {
  if (!payload) return;
  return 'options' in payload
    ? { mode: payload.mode, options: payload.options }
    : { blanks: payload.blanks.map(({ id, label }) => ({ id, label })) };
}
const item = (
  id: string,
  name: string,
  maxPoints: number,
  correctness: string,
  partialCredit = '',
  deductions = '',
) => ({
  id,
  name,
  maxPoints,
  correctness,
  partialCredit,
  deductions,
  knowledgeIds: [] as string[],
  deductionCap: null,
});
export function defaultRubric(format: QuestionFormat): Rubric {
  const items =
    format === 'DRAWING'
      ? [
          item(
            'geometry',
            '投影关系与作图正确性',
            80,
            '投影对应关系正确，已知条件与几何约束满足',
            '关键步骤正确可按比例得分',
            '同一几何错误不重复扣分',
          ),
          item(
            'drawing',
            '图线表达与作图规范',
            20,
            '辅助线、虚线和实线表达规范',
            '局部图线不规范酌情扣分',
            '依据图线证据扣分',
          ),
        ]
      : [
          item(
            'objective',
            '标准答案比对',
            100,
            format === 'CHOICE' ? '所选选项与标准答案一致' : '逐空核对标准答案及等价答案',
            '按已确认的标准答案比对',
          ),
        ];
  return { version: '', maxPoints: 100, items };
}
export function formatFields(format: QuestionFormat): Partial<Draft> {
  return {
    questionFormat: format,
    objectivePayload:
      format === 'CHOICE'
        ? {
            mode: 'SINGLE',
            options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: '' })),
            correctKeys: [],
          }
        : format === 'FILL_BLANK'
          ? { blanks: [{ id: createId(), acceptedAnswers: [''] }] }
          : null,
    geometryDocument: format === 'DRAWING' ? createDocument('THREE_VIEW') : null,
    answerGeometryDocument: null,
    studentEditorType: null,
    continueOnProblem: true,
    explanation: null,
    rubric: defaultRubric(format),
  };
}
export function initialDraft(chapter: string, initial?: QuestionInput, selftest = false): Draft {
  if (initial) {
    const editorType = initial.continueOnProblem
      ? initial.geometryDocument?.editorType
      : (initial.studentEditorType ?? 'ISOMETRIC');
    const answer = initial.answerGeometryDocument;
    return {
      ...initial,
      answerGeometryDocument:
        answer &&
        answer.editorType === editorType &&
        answer.entities.some(isSubmissionGeometry) &&
        (initial.continueOnProblem || answer.entities.every(isSubmissionGeometry))
          ? answer
          : null,
      studentEditorType: initial.continueOnProblem
        ? null
        : (initial.studentEditorType ?? 'ISOMETRIC'),
      objectivePayload:
        initial.questionFormat !== 'DRAWING' && !initial.objectivePayload
          ? formatFields(initial.questionFormat).objectivePayload
          : initial.objectivePayload,
      geometryDocument:
        !selftest && initial.questionFormat === 'DRAWING' && !initial.geometryDocument
          ? createDocument('THREE_VIEW')
          : initial.geometryDocument,
      reference: { ...initial.reference },
      rubric: { ...initial.rubric },
    };
  }
  return {
    questionFormat: 'DRAWING',
    visibility: 'PRIVATE',
    title: '',
    content: '',
    chapter,
    type: 'GEOMETRIC_CONSTRUCTION',
    knowledgeIds: [],
    assetIds: [],
    confirmed: false,
    reference: {
      version: '',
      content: '',
      assetIds: [],
      source: selftest ? 'STUDENT' : 'TEACHER',
      verified: false,
    },
    geometryDocument: selftest ? null : createDocument('THREE_VIEW'),
    answerGeometryDocument: null,
    continueOnProblem: true,
    studentEditorType: null,
    objectivePayload: null,
    explanation: null,
    stemSvg: null,
    rubric: defaultRubric('DRAWING'),
  };
}
export function questionsHref(area: string, schoolId?: string | null, bank?: QuestionVisibility) {
  const params = new URLSearchParams();
  if (area === 'admin') {
    if (schoolId) params.set('schoolId', schoolId);
    else params.set('scope', 'platform');
  }
  if (bank && bank !== 'PRIVATE') params.set('bank', bank);
  return '/' + area + '/questions' + (params.size ? '?' + params : '');
}
