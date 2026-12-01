import type { AuthRealm } from '@tuheng/contracts';
export const reauthChange = 'tuheng:reauth-change';
export const reauthKey = (realm: AuthRealm, actorId: string) =>
  'tuheng:reauth:' + realm + ':' + actorId;
export type RecentProof = { proof: string; expiresAt: number };
export function readProof(key: string): RecentProof | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      value &&
      typeof value.proof === 'string' &&
      value.proof &&
      Number.isFinite(value.expiresAt) &&
      value.expiresAt > Date.now()
    )
      return value;
    sessionStorage.removeItem(key);
  } catch {
    /* Storage may be disabled in this tab. */
  }
  return null;
}
export function storeProof(key: string, value: RecentProof | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch {
    /* Keep current-page authorization available. */
  }
  window.dispatchEvent(new CustomEvent(reauthChange, { detail: { key, value } }));
}
export function clearRealmProofs(realm: AuthRealm) {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith('tuheng:reauth:' + realm + ':')) sessionStorage.removeItem(key);
  } catch {
    /* No cached entries. */
  }
  window.dispatchEvent(new CustomEvent(reauthChange, { detail: { realm, value: null } }));
}
