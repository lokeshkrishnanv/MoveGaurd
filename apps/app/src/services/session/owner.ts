/**
 * Which account the on-device capture sessions and the offline outbox belong to.
 *
 * - `device` (device-only mode, the default): one device profile per browser, so every session is visible.
 * - `account` (cloud mode, signed in): only sessions recorded by that account are listed, resumed or submitted;
 *   new sessions are stamped with its uid.
 * - `signed_out` (cloud mode, nobody signed in): nothing is visible and nothing can be written.
 *
 * The cloud auth controller reports changes (see accountScope.ts). Kept in a tiny module of its own so the session
 * store and the outbox can both read it without import cycles.
 */
export type SessionScope = { kind: 'device' } | { kind: 'account'; uid: string } | { kind: 'signed_out' };

let scope: SessionScope = { kind: 'device' };
const listeners = new Set<() => void>();

export function getSessionScope(): SessionScope {
  return scope;
}

export function setSessionScope(next: SessionScope): void {
  const same =
    next.kind === scope.kind && (next.kind !== 'account' || (scope.kind === 'account' && scope.uid === next.uid));
  if (same) return;
  scope = next;
  for (const l of [...listeners]) l();
}

/** Notified when the account changes (pages re-read their lists). */
export function subscribeSessionScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** May the current account see (and write) this session or outbox entry? */
export function canAccessSession(item: { ownerUid?: string }, s: SessionScope = scope): boolean {
  if (s.kind === 'device') return true;
  if (s.kind === 'signed_out') return false;
  return item.ownerUid === s.uid;
}

/** The uid to stamp on new sessions and outbox entries (undefined in device-only mode). */
export function currentSessionOwner(s: SessionScope = scope): string | undefined {
  return s.kind === 'account' ? s.uid : undefined;
}

/** Tests only. */
export function resetSessionScopeForTests(): void {
  scope = { kind: 'device' };
  listeners.clear();
}
