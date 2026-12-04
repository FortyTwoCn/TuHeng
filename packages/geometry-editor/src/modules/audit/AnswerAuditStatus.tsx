import { Badge } from '@tuheng/ui';
import type { DrawingAuditReport } from '@tuheng/geometry-core';

export function AnswerAuditStatus({
  report,
  pending,
  error,
  locate,
}: {
  report: DrawingAuditReport;
  pending: boolean;
  error?: string;
  locate: (id?: string) => void;
}) {
  const failures = report.checks.filter((c) => c.severity === 'ERROR');
  return (
    <section className="geo-answer-audit" aria-label="参考答案格式审查">
      <div className="geo-answer-audit-heading">
        <strong>参考答案格式审查</strong>
        <span role="status">
          <Badge tone={failures.length || error ? 'red' : pending ? 'amber' : 'green'}>
            {error
              ? '校验中断'
              : pending
                ? '审查中'
                : failures.length
                  ? `未通过 · ${failures.length} 项错误`
                  : '通过'}
          </Badge>
        </span>
        <button type="button" className="button secondary" onClick={() => locate(failures[0]?.id)}>
          查看格式审核
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {failures.length > 0 && (
        <ul>
          {failures.map((c) => (
            <li key={c.id}>
              <strong>{c.title}</strong>　{c.detail}{' '}
              <button
                type="button"
                className="button ghost"
                aria-label={'定位' + c.title}
                onClick={() => locate(c.id)}
              >
                定位
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
