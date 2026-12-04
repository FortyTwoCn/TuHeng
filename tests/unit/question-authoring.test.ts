import { describe, expect, it } from 'vitest';
import {
  BankQuestionInput,
  PendingQuestionInput,
  QuestionDraftInput,
  PhotoAnalysis,
} from '@tuheng/contracts';
import { initialDraft, formatFields } from '../../apps/web/components/question-bank/model';
import { prepareQuestion } from '../../apps/web/components/question-bank/prepare-question';
import { removeChoice } from '../../apps/web/components/question-bank/ObjectiveQuestionFields';
import { normalizePhotoGeometry } from '../../packages/infrastructure/src/question-ai-geometry';
import { drawingPair, choice, questionFields } from '../question-bank-fixture';

const files = { stem: [], reference: [] };
const base = { ...initialDraft('投影'), title: '绘制投影', content: '根据图示补绘轮廓。' };
describe('题库编辑版本与正式版本', () => {
  it('returns field anchors and provides the CAD reference directly from the answer and explanation', () => {
    expect(prepareQuestion({ ...base, title: ' ' }, files)).toMatchObject({
      ok: false,
      issue: { field: 'title' },
    });
    expect(prepareQuestion({ ...base, content: ' ' }, files)).toMatchObject({
      ok: false,
      issue: { field: 'content' },
    });
    expect(prepareQuestion(base, files)).toMatchObject({
      ok: false,
      issue: { field: 'drawing-answer' },
    });
    const cad = { ...base, ...drawingPair() };
    expect(prepareQuestion(cad, files)).toMatchObject({
      ok: true,
      data: { reference: { content: '以标准编辑器参考答案图形为准' } },
    });
    expect(
      prepareQuestion({ ...cad, explanation: { summary: '先画两面投影', steps: [] } }, files),
    ).toMatchObject({ ok: true, data: { reference: { content: '先画两面投影' } } });
    expect(prepareQuestion({ ...cad, chapter: '字'.repeat(201) }, files)).toMatchObject({
      ok: false,
      issue: { field: 'chapter' },
    });
    expect(
      prepareQuestion({ ...cad, rubric: { ...cad.rubric, maxPoints: 1 } }, files),
    ).toMatchObject({ ok: false, issue: { field: 'rubric' } });
  });
  it('preserves partial rows in pending versions and requires a CAD pair on formal authoring', () => {
    const draft = { ...base, ...formatFields('FILL_BLANK'), content: '', title: '' };
    expect(prepareQuestion(draft, files, { pending: true })).toMatchObject({
      ok: true,
      data: { objectivePayload: draft.objectivePayload },
    });
    expect(PendingQuestionInput.safeParse(draft).success).toBe(true);
    expect(QuestionDraftInput.safeParse(draft).success).toBe(false);
    expect(BankQuestionInput.safeParse(questionFields()).success).toBe(false);
    expect(BankQuestionInput.safeParse(questionFields(drawingPair(true))).success).toBe(true);
    const historical = QuestionDraftInput.parse(questionFields({ geometryDocument: null }));
    expect(initialDraft('', historical).geometryDocument?.editorType).toBe('THREE_VIEW');
    expect(initialDraft('', historical, true).geometryDocument).toBeNull();
  });
  it('renumbers multiple correct choices and removes the deleted answer', () => {
    const four = {
      ...choice,
      mode: 'MULTIPLE' as const,
      options: [...'ABCD'].map((key) => ({ key, text: key + '图' })),
      correctKeys: ['B', 'D'],
    };
    expect(removeChoice(four, 'B')).toMatchObject({
      options: [
        { key: 'A', text: 'A图' },
        { key: 'B', text: 'C图' },
        { key: 'C', text: 'D图' },
      ],
      correctKeys: ['C'],
    });
  });
  it('keeps editing sources and PDFs while submitting only the selected figure representation', () => {
    const assets = {
      stem: [
        { id: 'sketch', name: '草图', mime: 'image/png' },
        { id: 'sheet', name: '图册', mime: 'application/pdf' },
      ],
      reference: [],
    };
    const q = {
      ...base,
      ...formatFields('CHOICE'),
      objectivePayload: choice,
      stemSvg: '<svg viewBox="0 0 2 2"><path d="M0 0L1 1"/></svg>',
    };
    expect(prepareQuestion(q, assets)).toMatchObject({ ok: true, data: { assetIds: ['sheet'] } });
    expect(prepareQuestion(q, assets, { svgOnly: false })).toMatchObject({
      ok: true,
      data: { assetIds: ['sketch', 'sheet'] },
    });
    expect(prepareQuestion(q, assets, { pending: true })).toMatchObject({
      ok: true,
      data: { assetIds: ['sheet'], reference: { privateStemAssetIds: ['sketch'] } },
    });
    expect(prepareQuestion({ ...q, stemSvg: null }, assets)).toMatchObject({
      ok: true,
      data: { assetIds: ['sketch', 'sheet'] },
    });
    expect(assets.stem).toHaveLength(2);
  });
  it('accepts explicit unknown photo answers and rejects an invented option key', () => {
    const a = {
      title: '投影',
      content: '选择视图',
      questionFormat: 'CHOICE',
      chapter: null,
      knowledgeIds: [],
      suggestedKnowledge: [],
      hasIllustration: true,
      editorType: null,
      studentEditorType: null,
      continueOnProblem: null,
    };
    expect(
      PhotoAnalysis.safeParse({ ...a, objectivePayload: { ...choice, correctKeys: [] } }).success,
    ).toBe(true);
    expect(
      PhotoAnalysis.safeParse({ ...a, objectivePayload: { ...choice, correctKeys: ['Z'] } })
        .success,
    ).toBe(false);
    expect(
      PhotoAnalysis.safeParse({
        ...a,
        questionFormat: 'FILL_BLANK',
        objectivePayload: { blanks: [{ id: 'h', acceptedAnswers: [''] }] },
      }).success,
    ).toBe(true);
    const { geometryDocument } = drawingPair();
    for (const answerGeometryDocument of [null, { entities: [] }, geometryDocument]) {
      const result = normalizePhotoGeometry(
        { geometryDocument, answerGeometryDocument },
        {
          action: 'photo-geometry',
          questionAssetId: 'image',
          editorType: 'THREE_VIEW',
          continueOnProblem: true,
        },
      );
      expect(result).toMatchObject({ geometryDocument, answerGeometryDocument: null });
    }
  });
  it('保留重建成功的题干，给引用无效的答案留下可人工续编的空纸', () => {
    const { geometryDocument } = drawingPair();
    const malformed = {
      entities: [{ kind: 'segment', startPoint: 'missing', endPoint: 'absent' }],
    };
    const command = {
      action: 'photo-geometry',
      questionAssetId: 'image',
      editorType: 'THREE_VIEW',
      continueOnProblem: true,
    } as const;
    expect(
      normalizePhotoGeometry({ geometryDocument, answerGeometryDocument: malformed }, command),
    ).toMatchObject({
      geometryDocument,
      answerGeometryDocument: null,
      warnings: [expect.stringContaining('参考答案无法载入')],
    });
    expect(() => normalizePhotoGeometry({ geometryDocument: malformed }, command)).toThrow();
  });
});
