import { useId } from 'react';
import type { ObjectiveAnswer } from '@tuheng/contracts';
import type { StudentObjective } from './model';
export function ObjectiveAnswerFields({
  payload,
  answer,
  change,
}: {
  payload: StudentObjective;
  answer: ObjectiveAnswer;
  change: (a: ObjectiveAnswer) => void;
}) {
  const group = useId();
  if ('options' in payload) {
    const selected = Array.isArray(answer) ? answer : [],
      multi = payload.mode === 'MULTIPLE';
    return (
      <fieldset className="qb-student-options">
        <legend>{multi ? '多选题 · 可选择多项' : '单选题 · 请选择一项'}</legend>
        {payload.options.map((o) => (
          <label className="question-choice" key={o.key}>
            <input
              type={multi ? 'checkbox' : 'radio'}
              name={group}
              checked={selected.includes(o.key)}
              onChange={(e) =>
                change(
                  multi
                    ? e.target.checked
                      ? [...selected, o.key]
                      : selected.filter((k) => k !== o.key)
                    : [o.key],
                )
              }
            />
            <b>{o.key}</b> {o.text}
          </label>
        ))}
      </fieldset>
    );
  }
  const values = Array.isArray(answer) ? {} : answer;
  return (
    <fieldset>
      <legend>填写作答</legend>
      {payload.blanks.map((b, i) => (
        <label key={b.id}>
          {b.label || '第 ' + (i + 1) + ' 空'}
          <input
            value={values[b.id] ?? ''}
            maxLength={2000}
            onChange={(e) => change({ ...values, [b.id]: e.target.value })}
          />
        </label>
      ))}
    </fieldset>
  );
}
