import { PendingQuestionInput, QuestionDraftInput } from '@tuheng/contracts';
import { auditDrawing, initialAnswerDocument } from '@tuheng/geometry-core';
import type { Attachments, Draft } from './model';

export type QuestionField =
  | 'title'
  | 'content'
  | 'objective'
  | 'drawing-answer'
  | 'drawing-problem'
  | 'chapter'
  | 'rubric'
  | 'figure'
  | 'explanation'
  | 'reference';
export type QuestionIssue = { field: QuestionField; message: string; auditCheckId?: string };
export type PreparedQuestion = { ok: true; data: Draft } | { ok: false; issue: QuestionIssue };
const fields: Record<string, QuestionField> = {
  title: 'title',
  content: 'content',
  objectivePayload: 'objective',
  answerGeometryDocument: 'drawing-answer',
  studentEditorType: 'drawing-answer',
  geometryDocument: 'drawing-problem',
  chapter: 'chapter',
  knowledgeIds: 'chapter',
  rubric: 'rubric',
  explanation: 'explanation',
  stemSvg: 'figure',
  reference: 'reference',
};
export function answerIssue(d: Draft, requireCad = true): QuestionIssue | undefined {
  if (d.questionFormat === 'DRAWING') {
    if (requireCad && !d.geometryDocument)
      return { field: 'drawing-problem', message: '请用标准编辑器建立题目图形。' };
    if (requireCad && d.geometryDocument) {
      const doc =
        d.answerGeometryDocument ??
        initialAnswerDocument(d.geometryDocument, d.continueOnProblem, d.studentEditorType)!;
      const audit = auditDrawing(doc, { requireAnswer: true });
      if (!audit.ok) {
        const failures = audit.checks.filter((c) => c.severity === 'ERROR');
        return {
          field: 'drawing-answer',
          auditCheckId: failures[0].id,
          message:
            '参考答案格式审查未通过。' + failures.map((c) => c.title + '：' + c.detail).join('；'),
        };
      }
    }
    return;
  }
  const p = d.objectivePayload;
  if (p && 'options' in p) {
    const empty = p.options.find((o) => !o.text.trim());
    if (empty) return { field: 'objective', message: '请填写选项 ' + empty.key + ' 的内容。' };
    if (p.correctKeys.length) return;
    return { field: 'objective', message: '请勾选正确选项作为标准答案。' };
  }
  if (p && 'blanks' in p) {
    const i = p.blanks.findIndex((b) => !b.acceptedAnswers[0]?.trim());
    if (i < 0) return;
    return { field: 'objective', message: '请填写第 ' + (i + 1) + ' 空的标准答案。' };
  }
  return { field: 'objective', message: '请补全本题的标准答案。' };
}
export function prepareQuestion(
  d: Draft,
  files: Attachments,
  { selftest = false, svgOnly = true, pending = false } = {},
): PreparedQuestion {
  if (!pending) {
    if (!d.title.trim())
      return { ok: false, issue: { field: 'title', message: '请填写题目名称。' } };
    if (!d.content.trim())
      return { ok: false, issue: { field: 'content', message: '请填写题目要求。' } };
    const issue = answerIssue(d, !selftest);
    if (issue) return { ok: false, issue };
    if (
      selftest &&
      !d.answerGeometryDocument &&
      !d.reference.content.trim() &&
      !files.reference.length
    )
      return {
        ok: false,
        issue: { field: 'reference', message: '请补充参考作图、关键步骤或答案附件。' },
      };
  }
  const drawing = d.questionFormat === 'DRAWING';
  const explanation = d.explanation && {
    ...d.explanation,
    steps: d.explanation.steps.filter((s) => s.trim()),
    keyPoints: d.explanation.keyPoints?.filter((s) => s.trim()),
    commonMistakes: d.explanation.commonMistakes?.filter((s) => s.trim()),
  };
  const p = d.objectivePayload;
  const hideSketches = !drawing && !!d.stemSvg && svgOnly;
  const result = (pending ? PendingQuestionInput : QuestionDraftInput).safeParse({
    ...d,
    title: d.title.trim(),
    content: d.content.trim(),
    explanation,
    objectivePayload:
      p && 'blanks' in p && !pending
        ? {
            blanks: p.blanks.map((b) => ({
              ...b,
              acceptedAnswers: b.acceptedAnswers.filter((s) => s.trim()),
            })),
          }
        : p,
    assetIds: files.stem
      .filter((f) => !hideSketches || !f.mime.startsWith('image/'))
      .map((a) => a.id),
    reference: {
      ...d.reference,
      assetIds: files.reference.map((a) => a.id),
      privateStemAssetIds: hideSketches
        ? files.stem.filter((f) => f.mime.startsWith('image/')).map((f) => f.id)
        : undefined,
      content:
        drawing && !selftest && d.answerGeometryDocument
          ? explanation?.summary.trim() || '以标准编辑器参考答案图形为准'
          : d.reference.content,
    },
    rubric: {
      ...d.rubric,
      items: d.rubric.items.map((i) => ({
        ...i,
        knowledgeIds: i.knowledgeIds.length
          ? i.knowledgeIds.filter((id) => d.knowledgeIds.includes(id))
          : d.knowledgeIds.length === 1
            ? d.knowledgeIds
            : [],
      })),
    },
  });
  if (!result.success) {
    const first = result.error.issues[0];
    const field = fields[String(first.path[0])] ?? (drawing ? 'drawing-answer' : 'objective');
    const hints: Partial<Record<QuestionField, string>> = {
      rubric: '请检查评分项名称、判定依据和分值合计。',
      chapter: '请检查章节和所选知识点。',
      objective: '请检查选项、空位和标准答案。',
      explanation: '请检查讲解摘要、步骤及其图元引用。',
      title: '题目名称最多 200 字。',
      content: '题目要求最多 12000 字。',
    };
    return { ok: false, issue: { field, message: hints[field] ?? first.message } };
  }
  return { ok: true, data: result.data };
}
