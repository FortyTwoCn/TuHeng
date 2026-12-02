import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { questionAIReadiness } from '@tuheng/domain';
import { questionRequest } from './question-client';

type Rows = Awaited<ReturnType<typeof questionAIReadiness>>;
export function useQuestionModels(active: boolean, schoolId?: string | null) {
  const [rows, setRows] = useState<Rows>(),
    [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void questionRequest<Rows>(
      '/ai' + (schoolId ? '?schoolId=' + encodeURIComponent(schoolId) : ''),
      undefined,
      abort.signal,
    )
      .then(setRows)
      .catch((e: Error) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [active, schoolId]);
  return { rows, error };
}
export function QuestionModelStatus({
  rows,
  error,
  admin,
}: {
  rows?: Rows;
  error: string;
  admin: boolean;
}) {
  if (!rows)
    return (
      <p className="muted small" role="status">
        {error || '正在检查 AI 模型绑定…'}
      </p>
    );
  return (
    <div className="qb-model-status" aria-label="题库 AI 模型状态">
      {rows.map((row) => (
        <span key={row.key} data-ready={row.ready} title={row.key}>
          {row.name.replace('题库 · ', '')} · {row.ready ? row.modelName + ' ✓' : '未就绪'}
        </span>
      ))}
      {rows.some((r) => !r.ready) && (
        <p>
          {admin ? (
            <Link href="/admin/models?tab=bindings">前往 AI 中心配置任务绑定</Link>
          ) : (
            '未就绪的任务请联系管理员配置模型。'
          )}
        </p>
      )}
    </div>
  );
}
