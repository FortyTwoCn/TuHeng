import { QuestionDraftInput, isSubmissionGeometry } from '@tuheng/contracts';
import type { Attachments, Draft } from './model';
export function prepareQuestion(d: Draft, files: Attachments, requireCadAnswer: boolean) {
  if (!d.title.trim() || !d.content.trim()) throw Error('请填写题目名称和题目要求');
  if (d.questionFormat === 'DRAWING') {
    if (
      d.geometryDocument &&
      requireCadAnswer &&
      !d.answerGeometryDocument?.entities.some(isSubmissionGeometry)
    )
      throw Error('请在标准答案图形中绘制作答图元');
    if (!d.answerGeometryDocument && !d.reference.content.trim() && !files.reference.length)
      throw Error('请补充参考作图、关键步骤或答案附件');
  }
  const p = d.objectivePayload;
  const explanation = d.explanation && {
    ...d.explanation,
    steps: d.explanation.steps.filter((s) => s.trim()),
    keyPoints: d.explanation.keyPoints?.filter((s) => s.trim()),
    commonMistakes: d.explanation.commonMistakes?.filter((s) => s.trim()),
  };
  const objectivePayload =
    p && 'blanks' in p
      ? {
          blanks: p.blanks.map((b) => ({
            ...b,
            acceptedAnswers: b.acceptedAnswers.filter((s) => s.trim()),
          })),
        }
      : p;
  if (p && 'blanks' in p && p.blanks.some((b) => !b.acceptedAnswers[0]?.trim()))
    throw Error('请为每个空位填写标准答案');
  const result = QuestionDraftInput.safeParse({
    ...d,
    title: d.title.trim(),
    content: d.content.trim(),
    explanation,
    objectivePayload,
    assetIds: files.stem.map((a) => a.id),
    reference: { ...d.reference, assetIds: files.reference.map((a) => a.id) },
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
  if (!result.success)
    throw Error(
      '请检查题目内容：' +
        result.error.issues
          .slice(0, 2)
          .map((i) => i.message)
          .join('，'),
    );
  return result.data;
}
