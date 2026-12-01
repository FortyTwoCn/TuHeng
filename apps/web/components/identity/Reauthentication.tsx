'use client';
import {
  createContext,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { AuthRealm } from '@tuheng/contracts';
import { identityRequest } from './client';
import { reauthKey, readProof, storeProof, reauthChange, type RecentProof } from './reauth-cache';
import { Dialog } from './Dialog';
import { SecretInput } from './SecretInput';

const ReauthenticationIdentity = createContext<string | null>(null);
export function ReauthenticationScope({
  actorId,
  children,
}: {
  actorId: string;
  children: ReactNode;
}) {
  return (
    <ReauthenticationIdentity.Provider value={actorId}>
      {children}
    </ReauthenticationIdentity.Provider>
  );
}
export type ReauthenticationHandle = {
  request: () => Promise<string | null>;
  invalidate: () => void;
};
export function Reauthentication({
  realm = 'STAFF',
  onProof,
  ref,
}: {
  realm?: AuthRealm;
  onProof?: (proof: string) => void;
  ref?: Ref<ReauthenticationHandle>;
}) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState(0);
  const notify = useRef(onProof);
  const actorId = useContext(ReauthenticationIdentity);
  const key = actorId ? reauthKey(realm, actorId) : null;
  const authorization = useRef<RecentProof | null>(null);
  useEffect(() => {
    const update = (value: RecentProof | null) => {
      authorization.current = value;
      setExpiresAt(value?.expiresAt ?? 0);
      notify.current?.(value?.proof ?? '');
    };
    const sync = (e: Event) => {
      const change = (e as CustomEvent).detail;
      if (change.key === key || change.realm === realm) update(change.value);
    };
    window.addEventListener(reauthChange, sync);
    update(key ? readProof(key) : null);
    return () => window.removeEventListener(reauthChange, sync);
  }, [realm, key]);
  const pending = useRef<{
    promise: Promise<string | null>;
    resolve: (value: string | null) => void;
  } | null>(null);
  useEffect(() => {
    notify.current = onProof;
  }, [onProof]);
  useEffect(
    () => () => {
      pending.current?.resolve(null);
    },
    [],
  );
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(
      () => {
        authorization.current = null;
        if (key) storeProof(key, null);
        setExpiresAt(0);
        notify.current?.('');
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, key]);
  function close() {
    pending.current?.resolve(null);
    pending.current = null;
    setOpen(false);
    setError('');
  }
  function request() {
    if (authorization.current && authorization.current.expiresAt > Date.now())
      return Promise.resolve(authorization.current.proof);
    if (pending.current) return pending.current.promise;
    let resolve!: (value: string | null) => void;
    const promise = new Promise<string | null>((done) => {
      resolve = done;
    });
    pending.current = { promise, resolve };
    setError('');
    setOpen(true);
    return promise;
  }
  useImperativeHandle(ref, () => ({
    request,
    invalidate: () => {
      authorization.current = null;
      if (key) storeProof(key, null);
      setExpiresAt(0);
      notify.current?.('');
    },
  }));
  return (
    <>
      <div className="identity-reauth">
        {expiresAt ? <ShieldCheck size={17} /> : <LockKeyhole size={17} />}
        <span role="status">
          {expiresAt
            ? '敏感操作已授权至 ' +
              new Date(expiresAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })
            : '敏感操作已锁定'}
        </span>
        {expiresAt ? (
          <button
            type="button"
            onClick={() => {
              const proof = authorization.current?.proof;
              authorization.current = null;
              setExpiresAt(0);
              notify.current?.('');
              if (key) storeProof(key, null);
              if (proof)
                void identityRequest('/api/identity/lock', { realm, proof }).catch((e) =>
                  setError(e.message),
                );
            }}
          >
            立即锁定
          </button>
        ) : (
          <button type="button" onClick={() => void request()}>
            验证身份
          </button>
        )}
      </div>
      <Dialog open={open} title="验证身份" busy={busy} onClose={close}>
        <p className="muted">输入当前密码，授权本次会话的敏感操作。授权有效期由服务器控制。</p>
        <form
          method="post"
          className="identity-dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = e.currentTarget;
            setBusy(true);
            setError('');
            try {
              const result = await identityRequest('/api/identity/reauthenticate', {
                realm,
                password: new FormData(form).get('password'),
              });
              const until = Date.parse(result.expiresAt);
              authorization.current = { proof: result.proof, expiresAt: until };
              if (key) storeProof(key, authorization.current);
              setExpiresAt(until);
              notify.current?.(result.proof);
              form.reset();
              setOpen(false);
              pending.current?.resolve(result.proof);
              pending.current = null;
            } catch (e) {
              form.reset();
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <SecretInput
            label="当前密码"
            name="password"
            autoComplete="current-password"
            required
            autoFocus
          />
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={close}>
              取消
            </button>
            <button className="button primary" disabled={busy}>
              {busy ? '正在验证…' : '验证并继续'}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
