import { useState } from 'react';
import type { Draft, Taxonomy, Update } from './model';
import { questionRequest } from './question-client';

export function TaxonomyPicker({
  catalog,
  onCatalog,
  draft,
  update,
  schoolId,
  working,
  suggestions = [],
}: {
  catalog: Taxonomy;
  onCatalog: (t: Taxonomy) => void;
  draft: Draft;
  update: Update;
  schoolId?: string | null;
  working: (value: boolean) => void;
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
  async function save(kind = adding, title = name.trim()) {
    if (!title || !kind || busy) return;
    setBusy(true);
    working(true);
    setError('');
    try {
      let updated = catalog;
      let chapter = current;
      if (kind === 'chapter' || !chapter) {
        const chapterName = kind === 'chapter' ? title : draft.chapter.trim();
        if (!chapterName) throw Error('请先选择或新增章节后再添加知识点');
        chapter = await questionRequest<Taxonomy['chapters'][number]>('/taxonomy', {
          kind: 'chapter',
          title: chapterName,
          schoolId,
        });
        updated = { ...catalog, chapters: [...catalog.chapters, chapter] };
        onCatalog(updated);
        update({ chapter: chapter.title });
      }
      if (kind === 'knowledge') {
        const existing = updated.knowledgePoints.find(
          (p) => p.title === title && p.chapter === chapter.title,
        );
        const point =
          existing ??
          (await questionRequest<Taxonomy['knowledgePoints'][number]>('/taxonomy', {
            kind,
            title,
            schoolId,
            chapterId: chapter.id,
          }));
        if (!existing)
          onCatalog({ ...updated, knowledgePoints: [...updated.knowledgePoints, point] });
        update({ knowledgeIds: [...new Set([...draft.knowledgeIds, point.id])] });
        setSearch('');
      }
      setAdding(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      working(false);
    }
  }
  const points = catalog.knowledgePoints.filter((p) => p.title.includes(search.trim()));
  return (
    <section className="panel qb-taxonomy">
      <h2>章节与知识点</h2>
      <div className="qb-inline">
        <label>
          章节
          <select
            disabled={busy}
            value={draft.chapter}
            onChange={(e) => {
              setError('');
              setAdding(undefined);
              update({ chapter: e.target.value });
            }}
          >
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
          disabled={busy}
          onClick={() =>
            !current && draft.chapter
              ? void save('chapter', draft.chapter.trim())
              : start('chapter')
          }
        >
          {!current && draft.chapter ? '一键创建推荐章节 “' + draft.chapter + '”' : '＋ 新增章节'}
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
          disabled={busy}
          onClick={() =>
            draft.chapter.trim()
              ? start('knowledge', search)
              : setError('请先选择或新增章节后再添加知识点')
          }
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
            onClick={() => void save()}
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
              disabled={busy}
              className="button ghost"
              onClick={() =>
                draft.chapter.trim()
                  ? void save('knowledge', s)
                  : setError('请先选择或新增章节后再添加知识点')
              }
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
