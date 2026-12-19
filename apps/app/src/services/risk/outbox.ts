/**
 * Outbox for recorded sessions that could not be analysed because the device was offline (cloud mode,
 * docs/ARCHITECTURE.md §5). The recording itself stays in the session store with status `processing`;
 * the outbox only remembers which sessions are waiting, so they can be retried when the device is back online.
 *
 * Entries are kept in localStorage under an `mg-` key, so "Delete all data" (services/data/deviceData.ts)
 * removes them together with everything else. An entry holds only a session id, timestamps and, in cloud mode,
 * the account that queued it: other accounts never see or submit it, and it is deleted at sign-out.
 */
import { canAccessSession, currentSessionOwner } from '../session/owner';

export interface OutboxEntry {
  clientSessionId: string;
  queuedAt: string;
  /** Number of submissions that failed because the device was offline */
  attempts: number;
  lastAttemptAt: string;
  /** Account that queued the session (cloud mode) */
  ownerUid?: string;
}

/** The subset of the Web Storage API the outbox needs (injectable for tests). */
export interface OutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Outbox {
  /** Entries of the signed-in account (all entries in device-only mode). */
  list(): OutboxEntry[];
  has(clientSessionId: string): boolean;
  /** Adds the session, or records another failed attempt when it is already queued. */
  enqueue(clientSessionId: string, now?: Date): OutboxEntry;
  remove(clientSessionId: string): void;
  /** Deletes every entry (any account) the predicate selects; returns how many were deleted. */
  purge(shouldRemove: (entry: OutboxEntry) => boolean): number;
}

export const OUTBOX_KEY = 'mg-outbox';
const MAX_ENTRIES = 50;

function isEntry(v: unknown): v is OutboxEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.clientSessionId === 'string' &&
    e.clientSessionId.length > 0 &&
    typeof e.queuedAt === 'string' &&
    typeof e.lastAttemptAt === 'string' &&
    typeof e.attempts === 'number' &&
    (e.ownerUid === undefined || typeof e.ownerUid === 'string')
  );
}

/** In-memory fallback when storage is unavailable (private mode, blocked storage). */
function memoryStorage(): OutboxStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

export function createOutbox(storage: OutboxStorage = memoryStorage()): Outbox {
  const read = (): OutboxEntry[] => {
    try {
      const raw = storage.getItem(OUTBOX_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch {
      return [];
    }
  };
  const write = (entries: OutboxEntry[]) => {
    try {
      if (entries.length) storage.setItem(OUTBOX_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
      else storage.removeItem(OUTBOX_KEY);
    } catch {
      // Storage full or blocked: the session itself is still safe in the session store.
    }
  };

  const visible = (): OutboxEntry[] => read().filter((e) => canAccessSession(e));

  return {
    list: visible,
    has: (id) => visible().some((e) => e.clientSessionId === id),
    enqueue(id, now = new Date()) {
      const entries = read();
      const at = now.toISOString();
      const existing = entries.find((e) => e.clientSessionId === id && canAccessSession(e));
      const owner = currentSessionOwner();
      const entry: OutboxEntry = existing
        ? { ...existing, attempts: existing.attempts + 1, lastAttemptAt: at }
        : { clientSessionId: id, queuedAt: at, attempts: 1, lastAttemptAt: at, ...(owner ? { ownerUid: owner } : {}) };
      write([...entries.filter((e) => e.clientSessionId !== id), entry]);
      return entry;
    },
    remove(id) {
      const entries = read();
      const next = entries.filter((e) => !(e.clientSessionId === id && canAccessSession(e)));
      if (next.length !== entries.length) write(next);
    },
    purge(shouldRemove) {
      const entries = read();
      const next = entries.filter((e) => !shouldRemove(e));
      if (next.length !== entries.length) write(next);
      return entries.length - next.length;
    },
  };
}

function browserStorage(): OutboxStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

let shared: Outbox | null = null;

/** The app-wide outbox (localStorage, or memory when storage is blocked). */
export function getOutbox(): Outbox {
  shared ??= createOutbox(browserStorage());
  return shared;
}

/**
 * Calls `onOnline` whenever the browser reports that the network is back. Returns an unsubscribe function.
 * `target` is injectable for tests (defaults to `window`).
 */
export function onBackOnline(onOnline: () => void, target: Pick<Window, 'addEventListener' | 'removeEventListener'> | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!target) return () => {};
  const handler = () => onOnline();
  target.addEventListener('online', handler);
  return () => target.removeEventListener('online', handler);
}
