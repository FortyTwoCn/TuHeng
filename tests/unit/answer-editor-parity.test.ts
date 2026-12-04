import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { EditorType, GeometryDocument, isSubmissionGeometry } from '@tuheng/contracts';
import { createQuestion, type Actor, type DataPort } from '@tuheng/domain';
import {
  addDrawing,
  auditDrawing,
  createDocument,
  initialAnswerDocument,
  loadGeometryDocument,
  moveEntities,
  synchronizeAnswerDocument,
} from '@tuheng/geometry-core';
import { boxDrawing, outline, rectangle, unjoinedBox } from '../drawing-projection-fixtures';
import { drawingPair, questionFields } from '../question-bank-fixture';
import { initialDraft } from '../../apps/web/components/question-bank/model';
import { prepareQuestion } from '../../apps/web/components/question-bank/prepare-question';

const actor: Actor = { id: 'teacher', name: '教师', roles: ['TEACHER'] };
function questionStore() {
  const create = vi.fn(async (_table: string, data: object) => ({ id: 'created', ...data }));
  const port = {
    get: async () => ({ id: 'point' }),
    list: async () => [],
    create,
    transaction: (work: (tx: DataPort) => Promise<unknown>) => work(port as unknown as DataPort),
  };
  return { db: port as unknown as DataPort, create };
}
function closedSheet(type: EditorType) {
  if (type !== 'ISOMETRIC' && type !== 'OBLIQUE_DIMETRIC') return boxDrawing(type);
  const doc = createDocument(type);
  outline(doc, 0, 'profile', rectangle(0, 0, 12, 6));
  return doc;
}

describe('教师参考与学生作图的底图和提交审核', () => {
  it.each(EditorType.options)('用 %s 的标准作答图纸初始化两端，续画继承设置和冻结图元', (type) => {
    const stem = drawingPair().geometryDocument;
    stem.settings.grid = 12;
    stem.sheet.allowAuxiliaryViews = false;
    const continued = initialAnswerDocument(stem, true, type)!;
    expect(continued).toEqual(stem);
    expect(continued.entities).not.toBe(stem.entities);
    expect(() =>
      moveEntities(continued, [continued.entities[0].id], { x: 1, y: 1 }, 'student'),
    ).toThrow('只读');
    expect(initialAnswerDocument(stem, false, type)).toEqual(createDocument(type));
    const historical = initialDraft('', {
      ...initialDraft(''),
      geometryDocument: stem,
      answerGeometryDocument: continued,
    });
    expect(historical.answerGeometryDocument).toBeNull();
    expect(initialAnswerDocument(stem, true)).toEqual(continued);
  });
  it('随题图刷新空答案，保留已画答案的 ID 和引用，拒绝破坏答案引用的题图修改', () => {
    const { geometryDocument: stem, answerGeometryDocument: answer } = drawingPair();
    const next = structuredClone(stem);
    next.settings.grid = 9;
    const point = next.entities.find((e) => e.kind === 'point')!;
    point.position.x += 2;
    expect(synchronizeAnswerDocument(stem, next, stem)).toBeNull();
    const merged = synchronizeAnswerDocument(stem, next, answer)!;
    expect(merged.settings).toEqual(next.settings);
    expect(merged.entities.filter(isSubmissionGeometry)).toEqual(
      answer.entities.filter(isSubmissionGeometry),
    );
    expect(merged.entities.filter((e) => !isSubmissionGeometry(e))).toEqual(next.entities);
    const bound = addDrawing(
      answer,
      'segment',
      point.viewId,
      [point.position, { x: 8, y: 7 }],
      'student',
      [point.id],
    );
    expect(() => synchronizeAnswerDocument(stem, createDocument(stem.editorType), bound)).toThrow();
  });
  it.each(EditorType.options)('审核、终审及领域用例均放行合法 %s', async (type) => {
    const doc = closedSheet(type);
    const input = questionFields({
      geometryDocument: createDocument('THREE_VIEW'),
      continueOnProblem: false,
      studentEditorType: type,
      answerGeometryDocument: doc,
    });
    expect(auditDrawing(doc)).toMatchObject({ ok: true });
    expect(prepareQuestion({ ...initialDraft(''), ...input }, { stem: [], reference: [] }).ok).toBe(
      true,
    );
    await expect(createQuestion(questionStore().db, actor, input)).resolves.toMatchObject({
      confirmed: true,
      answerGeometryDocument: { editorType: type },
    });
  });
  it('正式版本接受 3-19 的命名点、直线与作答平面两面投影', async () => {
    const answer = loadGeometryDocument(
      readFileSync('docs/geometry-examples/reconstruction/3-19-VH-SPATIAL.json', 'utf8'),
    );
    const stem = { ...answer, entities: answer.entities.filter((e) => !isSubmissionGeometry(e)) };
    const input = questionFields({ geometryDocument: stem, answerGeometryDocument: answer });
    expect(auditDrawing(answer, { requireAnswer: true })).toMatchObject({
      ok: true,
      reconstructionKind: 'DESCRIPTIVE_GEOMETRY',
    });
    await expect(createQuestion(questionStore().db, actor, input)).resolves.toMatchObject({
      confirmed: true,
    });
  });
  it.each(['悬空端点', '长对正', '重叠图元', '线型规范', '有效作答实体'])(
    '领域拒绝%s并保留草稿路径',
    async (reason) => {
      const doc = reason === '悬空端点' ? unjoinedBox().doc : closedSheet('THREE_VIEW');
      if (reason === '长对正') {
        for (const e of doc.entities)
          if (e.viewId === 'view-1' && e.kind === 'point') e.position.x += 3;
      } else if (reason === '重叠图元') {
        doc.entities.push({
          ...doc.entities.find((e) => e.kind === 'segment')!,
          id: 'copied-edge',
        });
      } else if (reason === '线型规范') {
        doc.entities.find((e) => e.kind === 'segment')!.appearance = { pattern: 'DASHED' };
      } else if (reason === '有效作答实体') doc.entities = [];
      const input = questionFields({
        geometryDocument: createDocument('THREE_VIEW'),
        answerGeometryDocument: doc,
      });
      const { db, create } = questionStore();
      expect(auditDrawing(doc, { requireAnswer: true }).ok).toBe(false);
      await expect(createQuestion(db, actor, input)).rejects.toMatchObject({
        code: 'ANSWER_GEOMETRY_AUDIT_FAILED',
        status: 422,
        details: expect.arrayContaining([expect.stringContaining(reason)]),
      });
      expect(create).not.toHaveBeenCalled();
      await expect(
        createQuestion(db, actor, { ...input, draft: true, confirmed: false }),
      ).resolves.toMatchObject({ confirmed: false });
    },
  );
  it('检查命名投影的重复边、未配对的作答点和非法图元', () => {
    const pair = drawingPair();
    const doc = pair.answerGeometryDocument;
    for (const v of doc.views) {
      const pts = doc.entities.filter((e) => e.viewId === v.id && e.kind === 'point');
      pts.forEach((p, i) => {
        if (p.kind === 'point')
          p.name = ['A', 'B'][i] + (v.id === 'view-0' ? '′' : v.id === 'view-2' ? '″' : '');
      });
    }
    expect(auditDrawing(doc)).toMatchObject({
      ok: true,
      reconstructionKind: 'DESCRIPTIVE_GEOMETRY',
    });
    const extra = addDrawing(doc, 'point', 'view-2', [{ x: 19, y: 48 }], 'student');
    expect(auditDrawing(extra).ok).toBe(false);
    const line = doc.entities.find((e) => e.kind === 'segment')!;
    const duplicate = { ...doc, entities: [...doc.entities, { ...line, id: 'repeated' }] };
    expect(auditDrawing(duplicate).checks).toContainEqual(
      expect.objectContaining({ category: 'OVERLAP', severity: 'ERROR' }),
    );
    const invalid = {
      ...doc,
      entities: [{ ...line, kind: 'invalid' }],
    } as unknown as GeometryDocument;
    expect(auditDrawing(invalid)).toMatchObject({
      ok: false,
      checks: [expect.objectContaining({ title: '图纸结构' })],
    });
  });
});
