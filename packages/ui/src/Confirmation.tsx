'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Dialog } from './Dialog';
type Confirm = (description: string, title?: string) => Promise<boolean>;
const Context = createContext<Confirm | null>(null);
export function useConfirmation() {
  const confirm = useContext(Context);
  if (!confirm) throw new Error('ConfirmationProvider required');
  return confirm;
}
export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const parent = useContext(Context);
  return parent ? children : <ConfirmationHost>{children}</ConfirmationHost>;
}
function ConfirmationHost({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<{ description: string; title: string } | null>(null);
  const pending = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => () => pending.current?.(false), []);
  const confirm = useCallback<Confirm>((description, title = '确认操作') => {
    if (pending.current) return Promise.resolve(false);
    return new Promise((resolve) => {
      pending.current = resolve;
      setPrompt({ description, title });
    });
  }, []);
  function finish(ok: boolean) {
    pending.current?.(ok);
    pending.current = null;
    setPrompt(null);
  }
  return (
    <Context.Provider value={confirm}>
      {children}
      <Dialog open={!!prompt} title={prompt?.title ?? '确认操作'} onClose={() => finish(false)}>
        <p>{prompt?.description}</p>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={() => finish(false)}>
            取消
          </button>
          <button type="button" className="button danger" onClick={() => finish(true)}>
            确认继续
          </button>
        </div>
      </Dialog>
    </Context.Provider>
  );
}
