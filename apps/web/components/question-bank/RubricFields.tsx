import { createId, type Rubric } from '@tuheng/contracts';
import type { Taxonomy } from './model';
export function RubricFields({
  value,
  change,
  knowledge,
  objective,
}: {
  value: Rubric;
  change: (r: Rubric) => void;
  knowledge: Taxonomy['knowledgePoints'];
  objective: boolean;
}) {
  const items = value.items;
  const set = (next: typeof items) =>
    change({ ...value, items: next, maxPoints: next.reduce((s, v) => s + v.maxPoints, 0) });
  function patch(i: number, data: Partial<(typeof items)[number]>) {
    set(items.map((v, n) => (i === n ? { ...v, ...data } : v)));
  }
  const points = (c: (typeof items)[number], i: number) => (
    <label>
      满分（分）
      <input
        type="number"
        min="0.1"
        max="10000"
        step="0.1"
        required
        value={c.maxPoints ? c.maxPoints / 10 : ''}
        onChange={(e) => patch(i, { maxPoints: Math.round(Number(e.target.value) * 10) })}
      />
    </label>
  );
  if (objective && items.length === 1)
    return (
      <section className="panel">
        <h2>评分细则</h2>
        {points(items[0], 0)}
        <p className="muted small">{items[0].correctness}</p>
      </section>
    );
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>评分细则</h2>
        <strong>满分 {value.maxPoints / 10} 分</strong>
      </div>
      {items.map((c, i) => (
        <fieldset key={c.id}>
          <legend>评分项 {i + 1}</legend>
          <div className="form-grid">
            <label>
              评分项名称
              <input value={c.name} onChange={(e) => patch(i, { name: e.target.value })} />
            </label>
            {points(c, i)}
            {(['correctness', 'partialCredit', 'deductions'] as const).map((key, n) => (
              <label key={key}>
                {['正确判定依据', '部分得分说明', '扣分条件'][n]}
                <textarea value={c[key]} onChange={(e) => patch(i, { [key]: e.target.value })} />
              </label>
            ))}
            <label>
              可选扣分上限（分）
              <input
                type="number"
                min={0}
                max={c.maxPoints / 10}
                step="0.1"
                value={c.deductionCap == null ? '' : c.deductionCap / 10}
                onChange={(e) =>
                  patch(i, {
                    deductionCap:
                      e.target.value === '' ? null : Math.round(Number(e.target.value) * 10),
                  })
                }
              />
            </label>
          </div>
          <div className="check-row">
            {knowledge.map((k) => (
              <label key={k.id}>
                <input
                  type="checkbox"
                  checked={c.knowledgeIds.includes(k.id)}
                  onChange={(e) =>
                    patch(i, {
                      knowledgeIds: e.target.checked
                        ? [...c.knowledgeIds, k.id]
                        : c.knowledgeIds.filter((x) => x !== k.id),
                    })
                  }
                />
                {k.title}
              </label>
            ))}
          </div>
          <button
            type="button"
            className="button ghost"
            disabled={items.length === 1}
            onClick={() => set(items.filter((_, n) => n !== i))}
          >
            移除此项
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="button secondary"
        onClick={() =>
          set([
            ...items,
            {
              id: createId(),
              name: '新增评分项',
              maxPoints: 10,
              knowledgeIds: [],
              correctness: '',
              partialCredit: '',
              deductions: '',
              deductionCap: null,
            },
          ])
        }
      >
        ＋ 添加评分项
      </button>
    </section>
  );
}
