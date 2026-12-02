import { useState, useEffect } from 'react';
import { formats, scopes } from './model';
import type { AssignmentOption } from '../../lib/assignment-questions';
import { questionRequest } from './question-client';
export function AssignmentQuestionPicker({
  initial,
  loadSchool,
  selected,
  select,
}: {
  initial: AssignmentOption[];
  loadSchool?: string;
  selected: string[];
  select: (s: string[]) => void;
}) {
  const [rows, setRows] = useState(loadSchool ? [] : initial),
    [error, setError] = useState(''),
    [scope, setScope] = useState(''),
    [format, setFormat] = useState('');
  useEffect(() => {
    if (!loadSchool) return;
    const c = new AbortController();
    questionRequest<{ versions: AssignmentOption[] }>(
      '?summary=1&schoolId=' + encodeURIComponent(loadSchool),
      undefined,
      c.signal,
    )
      .then((r) => {
        if (!c.signal.aborted) setRows(r.versions);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [loadSchool]);
  const visible = rows.filter(
    (q) => (!scope || q.visibility === scope) && (!format || q.questionFormat === format),
  );
  return (
    <section className="panel">
      <h2>从已确认题库选择</h2>
      <div className="form-grid">
        <label>
          题库范围
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">全部题库</option>
            {Object.entries(scopes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          题型
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="">全部题型</option>
            {Object.entries(formats).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {visible.map((q) => (
        <label className="question-choice" key={q.id}>
          <input
            type="checkbox"
            checked={selected.includes(q.id)}
            onChange={(e) =>
              select(e.target.checked ? [...selected, q.id] : selected.filter((x) => x !== q.id))
            }
          />
          <span>
            {q.title}
            <small>
              {formats[q.questionFormat]} · {scopes[q.visibility]} · 版本 {q.version}
            </small>
          </span>
          <strong>{(q.maxPoints / 10).toFixed(1)} 分</strong>
        </label>
      ))}
      {!visible.length && <p className="muted">此范围没有符合条件的已确认题目。</p>}
      <p>
        已选 {selected.length} 题 · 总分{' '}
        {(
          rows.filter((q) => selected.includes(q.id)).reduce((s, q) => s + q.maxPoints, 0) / 10
        ).toFixed(1)}{' '}
        分
      </p>
    </section>
  );
}
