import { createId, type ChoicePayload, type FillBlankPayload } from '@tuheng/contracts';
import type { Objective } from './model';

export function removeChoice(p: ChoicePayload, key: string): ChoicePayload {
  const correctKeys: string[] = [];
  const options = p.options
    .filter((o) => o.key !== key)
    .map((o, i) => {
      const nextKey = String.fromCharCode(65 + i);
      if (p.correctKeys.includes(o.key)) correctKeys.push(nextKey);
      return { ...o, key: nextKey };
    });
  return { ...p, options, correctKeys };
}

export function ObjectiveQuestionFields({
  value,
  onChange,
}: {
  value: Objective;
  onChange: (p: Objective) => void;
}) {
  return 'options' in value ? (
    <ChoiceFields value={value} change={onChange} />
  ) : (
    <BlankFields value={value} change={onChange} />
  );
}
function ChoiceFields({
  value: p,
  change,
}: {
  value: ChoicePayload;
  change: (v: ChoicePayload) => void;
}) {
  const multiple = p.mode === 'MULTIPLE';
  return (
    <section className="panel">
      <h2>选项与标准答案</h2>
      <label>
        选择方式
        <select
          value={p.mode}
          onChange={(e) =>
            change({
              ...p,
              mode: e.target.value as ChoicePayload['mode'],
              correctKeys: e.target.value === 'SINGLE' ? p.correctKeys.slice(0, 1) : p.correctKeys,
            })
          }
        >
          <option value="SINGLE">单选</option>
          <option value="MULTIPLE">多选</option>
        </select>
      </label>
      {p.options.map((o, i) => (
        <div key={o.key} className="qb-choice-row">
          <label className="check">
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name="correct-option"
              aria-label={'标准答案 ' + o.key}
              checked={p.correctKeys.includes(o.key)}
              onChange={(e) =>
                change({
                  ...p,
                  correctKeys: multiple
                    ? e.target.checked
                      ? [...p.correctKeys, o.key]
                      : p.correctKeys.filter((k) => k !== o.key)
                    : [o.key],
                })
              }
            />
            <b>{o.key}</b>
          </label>
          <input
            aria-label={'选项 ' + o.key}
            placeholder="选项内容"
            maxLength={2000}
            value={o.text}
            onChange={(e) =>
              change({
                ...p,
                options: p.options.map((x, n) => (n === i ? { ...x, text: e.target.value } : x)),
              })
            }
          />
          <button
            type="button"
            className="button ghost"
            aria-label={'删除选项 ' + o.key}
            disabled={p.options.length <= 2}
            onClick={() => change(removeChoice(p, o.key))}
          >
            删除
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={p.options.length >= 10}
        onClick={() => {
          const normalized = removeChoice(p, '');
          const key = String.fromCharCode(65 + normalized.options.length);
          change({ ...normalized, options: [...normalized.options, { key, text: '' }] });
        }}
      >
        ＋ 添加选项
      </button>
    </section>
  );
}
function BlankFields({
  value: p,
  change,
}: {
  value: FillBlankPayload;
  change: (v: FillBlankPayload) => void;
}) {
  function replace(index: number, patch: Partial<FillBlankPayload['blanks'][number]>) {
    change({ blanks: p.blanks.map((b, i) => (index === i ? { ...b, ...patch } : b)) });
  }
  return (
    <section className="panel">
      <h2>空位与标准答案</h2>
      {p.blanks.map((b, i) => (
        <fieldset key={b.id}>
          <legend>第 {i + 1} 空</legend>
          <label>
            第 {i + 1} 空 · 标准答案
            <input
              value={b.acceptedAnswers[0] ?? ''}
              maxLength={2000}
              onChange={(e) =>
                replace(i, { acceptedAnswers: [e.target.value, ...b.acceptedAnswers.slice(1)] })
              }
            />
          </label>
          <details>
            <summary>
              高级比对选项
              {(b.label ||
                b.acceptedAnswers.slice(1).some(Boolean) ||
                b.caseSensitive ||
                b.numericTolerance != null) &&
                ' · 已设置'}
            </summary>
            <div className="form-grid">
              <label>
                空位说明
                <input
                  value={b.label ?? ''}
                  maxLength={200}
                  onChange={(e) => replace(i, { label: e.target.value })}
                />
              </label>
              <label className="span-2">
                等价答案（每行一个）
                <textarea
                  rows={2}
                  value={b.acceptedAnswers.slice(1).join('\n')}
                  onChange={(e) =>
                    replace(i, {
                      acceptedAnswers: [b.acceptedAnswers[0] ?? '', ...e.target.value.split('\n')],
                    })
                  }
                />
              </label>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={b.caseSensitive ?? false}
                onChange={(e) => replace(i, { caseSensitive: e.target.checked })}
              />
              区分大小写
            </label>
            <label>
              数值允许误差
              <input
                type="number"
                min="0"
                step="any"
                placeholder="留空按文本比对"
                value={b.numericTolerance ?? ''}
                onChange={(e) =>
                  replace(i, {
                    numericTolerance: e.target.value === '' ? null : e.target.valueAsNumber,
                  })
                }
              />
            </label>
          </details>
          <button
            type="button"
            className="button ghost"
            disabled={p.blanks.length === 1}
            onClick={() => change({ blanks: p.blanks.filter((x) => x.id !== b.id) })}
          >
            删除此空
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={p.blanks.length >= 20}
        onClick={() => change({ blanks: [...p.blanks, { id: createId(), acceptedAnswers: [''] }] })}
      >
        ＋ 添加空位
      </button>
    </section>
  );
}
