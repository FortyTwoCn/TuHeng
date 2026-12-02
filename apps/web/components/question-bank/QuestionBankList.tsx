'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, Empty } from '@tuheng/ui';
import { BookOpen, Building2, LockKeyhole, Search } from 'lucide-react';
import { formatPoints, type QuestionVisibility, type QuestionFormat } from '@tuheng/contracts';
import { ActionButton } from '../Actions';
import { formats, scopes } from './model';

type Row = {
  id: string;
  questionId: string;
  title: string;
  content: string;
  chapter: string;
  points: { id: string; title: string }[];
  visibility: QuestionVisibility;
  questionFormat: QuestionFormat;
  version: number;
  confirmed: boolean;
  maxPoints: number;
  canEdit: boolean;
  own: boolean;
};
export function QuestionBankList({
  rows,
  initial,
  area,
  query,
  schoolId,
}: {
  rows: Row[];
  initial: QuestionVisibility;
  area: string;
  query: string;
  schoolId: string | null;
}) {
  const [scope, setScope] = useState(initial),
    [format, setFormat] = useState(''),
    [chapter, setChapter] = useState(''),
    [knowledge, setKnowledge] = useState(''),
    [search, setSearch] = useState('');
  const scoped = rows.filter((q) => q.visibility === scope);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    try {
      const message = sessionStorage.getItem('tuheng:question-notice');
      if (message) {
        sessionStorage.removeItem('tuheng:question-notice');
        queueMicrotask(() => setNotice(message));
        timer = setTimeout(() => setNotice(''), 6000);
      }
    } catch {
      /* Session storage may be disabled. */
    }
    return () => clearTimeout(timer);
  }, []);
  const points = new Map(
    scoped.flatMap((q) =>
      !chapter || q.chapter === chapter ? q.points.map((p) => [p.id, p.title] as const) : [],
    ),
  );
  const filtered = scoped.filter(
    (q) =>
      (!format || q.questionFormat === format) &&
      (!chapter || q.chapter === chapter) &&
      (!knowledge || q.points.some((p) => p.id === knowledge)) &&
      [q.title, q.content, q.chapter, ...q.points.map((p) => p.title)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <section className="panel question-workbench">
      {notice && (
        <p role="status" className="qb-toast">
          {notice}
        </p>
      )}
      <div className="qb-tabs qb-library-tabs" role="group" aria-label="题库范围">
        {(['PUBLIC', 'SCHOOL', 'PRIVATE'] as const)
          .filter((k) => k !== 'SCHOOL' || schoolId)
          .map((k) => {
            const Icon = { PUBLIC: BookOpen, SCHOOL: Building2, PRIVATE: LockKeyhole }[k];
            return (
              <button
                type="button"
                key={k}
                aria-pressed={scope === k}
                onClick={() => {
                  setScope(k);
                  setChapter('');
                  setKnowledge('');
                }}
              >
                <Icon size={17} /> {scopes[k]}{' '}
                <small>{rows.filter((q) => q.visibility === k).length}</small>
              </button>
            );
          })}
      </div>
      <div className="qb-filters">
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
        <label>
          章节
          <select
            value={chapter}
            onChange={(e) => {
              setChapter(e.target.value);
              setKnowledge('');
            }}
          >
            <option value="">全部章节</option>
            {[...new Set(scoped.map((q) => q.chapter).filter(Boolean))].sort().map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          知识点
          <select value={knowledge} onChange={(e) => setKnowledge(e.target.value)}>
            <option value="">全部知识点</option>
            {[...points].map(([id, title]) => (
              <option value={id} key={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          关键词
          <span className="qb-search">
            <Search size={16} />
            <input
              type="search"
              value={search}
              placeholder="搜索题目或题干"
              onChange={(e) => setSearch(e.target.value)}
            />
          </span>
        </label>
      </div>
      <div className="panel-heading">
        <h2>{scopes[scope]}</h2>
        <span className="muted small">{filtered.length} 道题目</span>
      </div>
      {filtered.map((q) => {
        const path = '/' + area + '/questions/' + q.id;
        return (
          <article key={q.id} className="qb-list-row">
            <div>
              <div className="metadata">
                <Badge>{formats[q.questionFormat]}</Badge>
                <Badge tone="neutral">{scopes[q.visibility].slice(0, 2)}</Badge>
                <span>v{q.version}</span>
                <Badge tone={q.confirmed ? 'green' : 'amber'}>
                  {q.confirmed ? '教师已确认' : '待确认'}
                </Badge>
              </div>
              <h3>{q.title || '未命名草稿'}</h3>
              <div className="metadata">
                <span>{q.chapter || '未分章'}</span>
                {q.points.map((p) => (
                  <span key={p.id}>{p.title}</span>
                ))}
                <strong>{formatPoints(q.maxPoints)} 分</strong>
              </div>
            </div>
            <div className="button-row">
              {!q.own && (
                <Link className="button ghost" href={path + '/detail' + query}>
                  查看详情
                </Link>
              )}
              {!q.own && q.confirmed && (
                <ActionButton name="question-copy" data={{ schoolId, versionId: q.id }}>
                  复制为我的私有题
                </ActionButton>
              )}
              {q.canEdit && (
                <>
                  <Link className="button secondary" href={path + query}>
                    {q.confirmed ? '编辑新版本' : '继续编辑确认'}
                  </Link>
                  <ActionButton
                    name="question-disable"
                    data={{ schoolId, id: q.questionId }}
                    confirm="停用这道题目？已有作业保留原版本。"
                    className="button ghost"
                  >
                    停用
                  </ActionButton>
                </>
              )}
            </div>
          </article>
        );
      })}
      {!filtered.length && (
        <Empty
          title={scoped.length ? '没有符合筛选条件的题目' : '此题库暂无题目'}
          description={
            scoped.length
              ? '调整题型、章节、知识点或关键词后再试。'
              : '创建题目并完成终审后，即可在这里选用。'
          }
        />
      )}
    </section>
  );
}
