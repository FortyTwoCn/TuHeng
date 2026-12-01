'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CredentialCard, DeliveryKind } from '@tuheng/contracts';
import { identityRequest, identityMessage } from './client';
import type { ReauthenticationHandle } from './Reauthentication';
import { reauthChange } from './reauth-cache';
import { Dialog } from './Dialog';

export function useCredentialReceipt(auth: RefObject<ReauthenticationHandle | null>) {
  const [cards, setCards] = useState<CredentialCard[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    function clear() {
      active.current?.abort();
      setCards([]);
    }
    const hide = () => {
      if (document.hidden) clear();
    };
    const lock = (e: Event) => {
      if (!(e as CustomEvent).detail.value) clear();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', clear);
    window.addEventListener(reauthChange, lock);
    return () => {
      active.current?.abort();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener(reauthChange, lock);
    };
  }, []);
  useEffect(() => {
    if (cards.length) {
      const timer = setTimeout(() => setCards([]), 120000);
      return () => clearTimeout(timer);
    }
  }, [cards]);
  async function receive(batchId: string, kind: DeliveryKind, format: 'xlsx' | 'cards') {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    setCards([]);
    try {
      const proof = await auth.current?.request();
      if (!proof || controller.signal.aborted) return;
      const { token } = await identityRequest(
        '/api/credentials',
        { operation: 'prepare', batchId, kind, proof },
        'STAFF',
        controller.signal,
      );
      if (format === 'cards') {
        const data = await identityRequest(
          '/api/credentials',
          { token, format },
          'STAFF',
          controller.signal,
        );
        if (!controller.signal.aborted && !document.hidden) setCards(data);
      } else {
        const response = await fetch('/api/credentials', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'x-tuheng-realm': 'STAFF' },
          body: JSON.stringify({ token }),
        });
        if (!response.ok) {
          const { error } = await response.json();
          if (error === 'RECENT_AUTH_REQUIRED') auth.current?.invalidate();
          throw new Error(identityMessage(error));
        }
        const url = URL.createObjectURL(await response.blob()),
          link = document.createElement('a');
        link.href = url;
        link.download =
          { TEACHER: '教师', STUDENT: '学生', SCHOOL_ADMIN: '学校管理员' }[kind] + '初始凭据.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError((e as Error).message);
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    clearError: () => setError(''),
    receive,
    dialog: cards.length > 0 && <CredentialCards cards={cards} onClose={() => setCards([])} />,
  };
}
function CredentialCards({ cards, onClose }: { cards: CredentialCard[]; onClose: () => void }) {
  const [notice, setNotice] = useState('');
  async function copy(value: string) {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(value);
      else {
        const field = document.createElement('textarea');
        field.value = value;
        document.querySelector('dialog.credential-cards')?.append(field);
        try {
          field.select();
          if (!document.execCommand('copy')) throw Error();
        } finally {
          field.value = '';
          field.remove();
        }
      }
      setNotice('已复制。');
    } catch {
      setNotice('无法访问剪贴板，请选中需要的字段复制。');
    }
  }
  return (
    <Dialog open title="初始凭据交付卡" className="credential-cards" onClose={onClose}>
      <p>请安全交给本人。卡片将在两分钟后或切到其他标签页时清除。</p>
      {cards.map((c) => (
        <article key={c.loginId} className="identity-panel">
          <h3>
            {c.name} · {c.school}
          </h3>
          {c.classes.length > 0 && <p>{c.classes.join('、')}</p>}
          <label>
            {c.kind === 'STUDENT' ? '学号' : '登录 ID'}
            <input value={c.loginId} readOnly />
          </label>
          <label>
            临时密码
            <input value={c.password} readOnly autoComplete="off" spellCheck={false} />
          </label>
          <p>
            有效至{' '}
            <time dateTime={c.expiresAt}>{new Date(c.expiresAt).toLocaleString('zh-CN')}</time>
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void copy(c.loginId + '\n' + c.password)}
            >
              一键复制账号与密码
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => void copy(c.password)}
            >
              仅复制密码
            </button>
          </div>
        </article>
      ))}
      <p role="status">{notice}</p>
      <button type="button" className="button secondary" onClick={onClose}>
        关闭并清除卡片
      </button>
    </Dialog>
  );
}
