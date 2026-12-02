import type { QuestionExplanation } from '@tuheng/contracts';
export function ExplanationFields({
  value,
  change,
}: {
  value?: QuestionExplanation | null;
  change: (v: QuestionExplanation | null) => void;
}) {
  const v = value ?? { summary: '', steps: [], keyPoints: [], commonMistakes: [] };
  function update(patch: Partial<QuestionExplanation>) {
    const next = { ...v, ...patch };
    change(
      next.summary ||
        next.steps.some(Boolean) ||
        next.keyPoints?.some(Boolean) ||
        next.commonMistakes?.some(Boolean) ||
        next.constructionAnimation
        ? next
        : null,
    );
  }
  return (
    <>
      <label>
        讲解摘要
        <textarea
          rows={2}
          value={v.summary}
          onChange={(e) => update({ summary: e.target.value })}
        />
      </label>
      <div className="form-grid">
        {(['steps', 'keyPoints', 'commonMistakes'] as const).map((key, i) => (
          <label key={key}>
            {['解析步骤', '核心考点', '易错提示'][i]}（每行一项）
            <textarea
              rows={3}
              value={(v[key] ?? []).join('\n')}
              onChange={(e) => update({ [key]: e.target.value.split('\n') })}
            />
          </label>
        ))}
      </div>
    </>
  );
}
