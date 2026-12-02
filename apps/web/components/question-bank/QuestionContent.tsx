import {
  sanitizeQuestionSvg,
  type ObjectiveAnswer,
  type QuestionExplanation,
} from '@tuheng/contracts';
import type { StudentObjective } from './model';
export function StemFigure({ svg }: { svg?: string | null }) {
  if (!svg) return null;
  let safe;
  try {
    safe = sanitizeQuestionSvg(svg);
  } catch {
    return (
      <p role="alert" className="alert error">
        SVG 无法预览，请检查 XML 和 viewBox。
      </p>
    );
  }
  return (
    <figure className="qb-figure">
      <img
        alt="题目矢量插图"
        src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(safe.svg)}
      />
      {safe.warnings.length > 0 && <figcaption>{safe.warnings.join('，')}</figcaption>}
    </figure>
  );
}
export function ExplanationView({ value }: { value?: QuestionExplanation | null }) {
  if (!value) return null;
  return (
    <section className="qb-explanation">
      <h3>题目讲解</h3>
      <p>{value.summary}</p>
      {[
        ['解析步骤', value.steps],
        ['核心考点', value.keyPoints],
        ['易错提示', value.commonMistakes],
      ].map(
        ([title, lines]) =>
          Array.isArray(lines) &&
          lines.length > 0 && (
            <div key={String(title)}>
              <h4>{title}</h4>
              <ol>
                {lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
            </div>
          ),
      )}
    </section>
  );
}
export function ObjectiveReadout({
  payload,
  answer,
  standard = false,
}: {
  payload?: StudentObjective | null;
  answer?: ObjectiveAnswer | null;
  standard?: boolean;
}) {
  if (!payload) return null;
  if ('options' in payload) {
    const correct =
      standard && 'correctKeys' in payload && Array.isArray(payload.correctKeys)
        ? payload.correctKeys
        : undefined;
    return (
      <div>
        <ul className="qb-options">
          {payload.options.map((o) => (
            <li key={o.key}>
              <b>{o.key}</b> {o.text}
            </li>
          ))}
        </ul>
        {answer && Array.isArray(answer) && (
          <p>
            <strong>学生作答</strong>　{answer.join('、') || '未作答'}
          </p>
        )}
        {correct && (
          <p>
            <strong>标准答案</strong>　{correct.join('、')}
          </p>
        )}
      </div>
    );
  }
  return (
    <ol className="qb-blanks">
      {payload.blanks.map((b, i) => (
        <li key={b.id}>
          <strong>{b.label || '第 ' + (i + 1) + ' 空'}</strong>
          {answer && !Array.isArray(answer) && <p>学生作答　{answer[b.id] || '未作答'}</p>}
          {standard && 'acceptedAnswers' in b && Array.isArray(b.acceptedAnswers) && (
            <p>
              标准答案　{b.acceptedAnswers.join(' / ')}
              {'caseSensitive' in b && b.caseSensitive === true && '（区分大小写）'}
              {'numericTolerance' in b &&
                typeof b.numericTolerance === 'number' &&
                '（允许误差 ±' + b.numericTolerance + '）'}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
