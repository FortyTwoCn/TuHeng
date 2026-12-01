'use client';
import { useEffect, useRef, useState } from 'react';
import { identityRequest } from './client';
import { credentialCardLimit } from '@tuheng/contracts';
import { useCredentialReceipt } from './CredentialReceipt';
import { Reauthentication, type ReauthenticationHandle } from './Reauthentication';
import { RefreshCw, Download } from 'lucide-react';
export function CredentialDelivery({
  schoolId,
  batchId,
  siteAdmin = false,
}: {
  schoolId: string;
  batchId?: string;
  siteAdmin?: boolean;
}) {
  const auth = useRef<ReauthenticationHandle>(null);
  const [batches, setBatches] = useState<
      {
        id: string;
        expiresAt: string;
        createdAt: string;
        expired: boolean;
        title: string;
        subtitle: string;
        creator: string;
        available: number;
        kinds: {
          kind: 'TEACHER' | 'STUDENT' | 'SCHOOL_ADMIN';
          total: number;
          available: number;
          unavailable: number;
        }[];
      }[]
    >([]),
    [message, setMessage] = useState('');
  const { receive, busy, error, dialog } = useCredentialReceipt(auth);
  const [focus, setFocus] = useState(batchId);
  const [page, setPage] = useState(0),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    identityRequest(
      '/api/organization/deliveries?' +
        new URLSearchParams({ schoolId, page: String(page), ...(focus ? { batchId: focus } : {}) }),
      undefined,
      'STAFF',
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted) {
          setBatches(r.items);
          setTotal(r.total);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setMessage(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [schoolId, focus, page, revision]);
  return (
    <section className="identity-panel delivery-console">
      <header className="org-section-heading">
        <h2>初始凭据交付</h2>
        <button
          className="button secondary"
          type="button"
          disabled={loading || busy}
          onClick={() => {
            setLoading(true);
            setRevision((v) => v + 1);
          }}
        >
          <RefreshCw size={16} aria-hidden="true" />
          刷新交付状态
        </button>
      </header>
      <p className="delivery-note">
        导出窗口 24 小时；临时密码 7
        天有效。用户改密或再次重置后，旧凭据立即失效。数量为最近查询结果，下载时会再次校验。
      </p>
      <Reauthentication ref={auth} />
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
      {dialog}
      {focus && (
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setFocus(undefined);
            setLoading(true);
          }}
        >
          查看全部批次
        </button>
      )}
      {loading && <p role="status">正在读取交付状态…</p>}
      {!loading && !batches.length && <p>暂无凭据交付批次。</p>}
      {batches.map((b) => (
        <article key={b.id} className="delivery-batch">
          <header className="delivery-batch-heading">
            <h3>{b.title}</h3>
            <span className={'org-status' + (b.expired ? ' is-archived' : '')}>
              {b.expired ? '交付已过期' : '交付窗口开放'}
            </span>
          </header>
          <p>{b.subtitle}</p>
          <p>
            创建人 {b.creator} · {new Date(b.createdAt).toLocaleString('zh-CN')}
            <br />
            导出截止：
            {new Date(b.expiresAt).toLocaleString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              hour12: false,
            })}
            （北京时间）
          </p>
          <div className="credential-kinds">
            {b.kinds
              .filter((k) => k.total > 0 && (k.kind !== 'SCHOOL_ADMIN' || siteAdmin))
              .map((k) => (
                <div key={k.kind} className="credential-kind">
                  <p>
                    <strong>
                      {k.kind === 'TEACHER' ? '教师' : k.kind === 'STUDENT' ? '学生' : '学校管理员'}
                    </strong>
                    {' · '}可交付 {k.available} · 失效 {k.unavailable}
                  </p>
                  {b.available <= credentialCardLimit && k.available > 0 && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy || b.expired}
                      onClick={() => void receive(b.id, k.kind, 'cards')}
                    >
                      查看/复制凭据卡
                    </button>
                  )}
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy || !k.available || b.expired}
                    onClick={() => void receive(b.id, k.kind, 'xlsx')}
                  >
                    <Download size={15} />
                    下载 Excel
                  </button>
                </div>
              ))}
          </div>
        </article>
      ))}
      <div className="choice-pagination">
        <button
          disabled={loading || !page}
          onClick={() => {
            setLoading(true);
            setPage((v) => v - 1);
          }}
        >
          上一页批次
        </button>
        <span>
          第 {page + 1} 页 · 共 {total} 批
        </span>
        <button
          disabled={loading || (page + 1) * 10 >= total}
          onClick={() => {
            setLoading(true);
            setPage((v) => v + 1);
          }}
        >
          下一页批次
        </button>
      </div>
    </section>
  );
}
