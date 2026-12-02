import { useState } from 'react';
import type { Draft, Taxonomy, Update } from './model';
import { questionRequest } from './question-client';

export function TaxonomyPicker({
  catalog,
  onCatalog,
  draft,
  update,
  schoolId,
  suggestions = [],
}: {
  catalog: Taxonomy;
  onCatalog: (t: Taxonomy) => void;
  draft: Draft;
  update: Update;
  schoolId?: string | null;
  suggestions?: string[];
}) {
  const [adding, setAdding] = useState<'chapter' | 'knowledge'>();
  const [name, setName] = useState(''),
    [search, setSearch] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const current = catalog.chapters.find((c) => c.title === draft.chapter);
  function start(kind: 'chapter' | 'knowledge', value = '') {
    setAdding(kind);
    setName(value);
    setError('');
  }
  async function save() {
    if (!name.trim() || !adding) return;
    setBusy(true);
    setError('');
    try {
      const cmd = {
        kind: adding,
        title: name.trim(),
        schoolId,
        ...(adding === 'knowledge' ? { chapterId: current?.id, chapter: draft.chapter } : {}),
      };
      const row = await questionRequest<{
        id: string;
        title: string;
        chapter: string;
        chapterId: string;
      }>('/taxonomy', cmd);
      if (adding === 'chapter') {
        onCatalog({ ...catalog, chapters: [...catalog.chapters, row] });
        update({ chapter: row.title });
      } else {
        onCatalog({ ...catalog, knowledgePoints: [...catalog.knowledgePoints, row] });
        update({ knowledgeIds: [...draft.knowledgeIds, row.id] });
        setSearch('');
      }
      setAdding(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const points = catalog.knowledgePoints.filter((p) => p.title.includes(search.trim()));
  return (
    <section className="panel qb-taxonomy">
      <h2>章节与知识点</h2>
      <div className="qb-inline">
        <label>
          章节
          <select value={draft.chapter} onChange={(e) => update({ chapter: e.target.value })}>
            <option value="">未分章</option>
            {draft.chapter && !current && <option>{draft.chapter}</option>}
            {catalog.chapters.map((c) => (
              <option key={c.id}>{c.title}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button secondary"
          onClick={() => start('chapter', current ? '' : draft.chapter)}
        >
          ＋ 新增章节
        </button>
      </div>
      <div className="qb-inline">
        <label>
          搜索知识点
          <input
            type="search"
            placeholder="输入知识点名称"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="button secondary"
          disabled={!current}
          onClick={() => start('knowledge', search)}
        >
          ＋ 新增知识点
        </button>
      </div>
      {adding && (
        <fieldset className="qb-inline">
          <label>
            {adding === 'chapter' ? '新章节名称' : '新知识点名称'}
            <input
              autoFocus
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void save();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="button primary"
            disabled={busy || !name.trim()}
            onClick={save}
          >
            创建并选中
          </button>
          <button
            type="button"
            className="button ghost"
            disabled={busy}
            onClick={() => setAdding(undefined)}
          >
            取消
          </button>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      {suggestions.length > 0 && (
        <p className="small">
          AI 建议知识点　
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!current}
              className="button ghost"
              onClick={() => start('knowledge', s)}
            >
              {s}
            </button>
          ))}
        </p>
      )}
      {[true, false].map((local) => {
        const rows = points.filter((p) => (p.chapter === draft.chapter) === local);
        return (
          rows.length > 0 && (
            <fieldset key={String(local)}>
              <legend>{local ? '当前章节' : '其他章节'}</legend>
              <div className="check-row">
                {rows.map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={draft.knowledgeIds.includes(p.id)}
                      onChange={(e) =>
                        update({
                          knowledgeIds: e.target.checked
                            ? [...draft.knowledgeIds, p.id]
                            : draft.knowledgeIds.filter((k) => k !== p.id),
                        })
                      }
                    />
                    {p.title}
                  </label>
                ))}
              </div>
            </fieldset>
          )
        );
      })}
      {!points.length && <p className="muted small">没有匹配的知识点。</p>}
    </section>
  );
}
