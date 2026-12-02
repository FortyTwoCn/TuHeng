import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { PendingQuestionInput } from '@tuheng/contracts';
import type { Attachments, Draft } from './model';

const file = z.object({ id: z.string(), name: z.string(), mime: z.string() });
const savedDraft = z.object({
  owner: z.string(),
  version: z.literal(1),
  draft: PendingQuestionInput.safeExtend({ stemSvg: z.string().max(204800).nullish() }),
  files: z.object({ stem: file.array().max(10), reference: file.array().max(10) }),
  svgOnly: z.boolean(),
  suggestions: z.array(z.string()),
});
export type DraftSession = {
  draft: Draft;
  files: Attachments;
  svgOnly: boolean;
  suggestions: string[];
};
export function useQuestionDraftSession(
  key: string | null,
  owner: string,
  data: DraftSession,
  dirty: boolean,
) {
  const [recovery, setRecovery] = useState<DraftSession>();
  const [loaded, setLoaded] = useState(false),
    [storageError, setStorageError] = useState(false);
  const written = useRef(false);
  useEffect(() => {
    if (!key) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      try {
        const raw = sessionStorage.getItem(key);
        const saved = raw && savedDraft.safeParse(JSON.parse(raw));
        if (saved && saved.success && saved.data.owner === owner) setRecovery(saved.data);
      } catch {
        /* The browser may disable session storage. */
      }
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [key, owner]);
  useEffect(() => {
    if (!key || !loaded || recovery) return;
    try {
      if (dirty) {
        sessionStorage.setItem(key, JSON.stringify({ ...data, version: 1, owner }));
        written.current = true;
      } else if (written.current) {
        sessionStorage.removeItem(key);
        written.current = false;
      }
    } catch {
      queueMicrotask(() => setStorageError(true));
    }
  }, [key, owner, data, dirty, loaded, recovery]);
  function clear() {
    try {
      if (key) sessionStorage.removeItem(key);
    } catch {
      /* Storage is optional. */
    }
    written.current = false;
    setRecovery(undefined);
  }
  return { recovery, clear, storageError };
}
