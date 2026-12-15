/**
 * IndexedDB session store (database `moveguard-sessions`, via idb). Every write is a single readwrite
 * transaction on one record, so a checkpoint is either fully stored or not at all (atomic per session).
 * The connection closes itself when another tab or "delete my data" needs to upgrade or delete the database.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SessionCheckpoint, SessionStatus } from '@moveguard/core';
import { isExpired, isUnfinished } from './rules';
import type { SessionStore } from './types';

export const SESSION_DB_NAME = 'moveguard-sessions';
const DB_VERSION = 1;
const STORE = 'sessions';

interface SessionDB extends DBSchema {
  sessions: { key: string; value: SessionCheckpoint; indexes: { updatedAt: string } };
}

export class SessionNotFoundError extends Error {
  constructor(id: string) {
    super(`Session ${id} was not found on this device`);
    this.name = 'SessionNotFoundError';
  }
}

export function validateCheckpoint(cp: SessionCheckpoint): void {
  if (!cp || typeof cp.clientSessionId !== 'string' || !cp.clientSessionId) throw new TypeError('Checkpoint needs a clientSessionId');
  if (!cp.session || cp.session.clientSessionId !== cp.clientSessionId) throw new TypeError('Checkpoint session id mismatch');
  if (!Array.isArray(cp.session.frames) || !Array.isArray(cp.session.reps)) throw new TypeError('Checkpoint session is malformed');
}

const byUpdatedDesc = (a: SessionCheckpoint, b: SessionCheckpoint): number =>
  a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;

export class IdbSessionStore implements SessionStore {
  private dbPromise: Promise<IDBPDatabase<SessionDB>> | null = null;

  constructor(private readonly factoryName: string = SESSION_DB_NAME) {}

  private db(): Promise<IDBPDatabase<SessionDB>> {
    if (!this.dbPromise) {
      const promise = openDB<SessionDB>(this.factoryName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE)) {
            const store = db.createObjectStore(STORE, { keyPath: 'clientSessionId' });
            store.createIndex('updatedAt', 'updatedAt');
          }
        },
        blocking: () => {
          // Another context wants to delete or upgrade the database: get out of its way.
          void promise.then((db) => db.close());
          this.dbPromise = null;
        },
        terminated: () => {
          this.dbPromise = null;
        },
      });
      promise.catch(() => {
        this.dbPromise = null;
      });
      this.dbPromise = promise;
    }
    return this.dbPromise;
  }

  async save(checkpoint: SessionCheckpoint): Promise<void> {
    validateCheckpoint(checkpoint);
    const db = await this.db();
    await db.put(STORE, checkpoint);
  }

  async get(clientSessionId: string): Promise<SessionCheckpoint | undefined> {
    if (!clientSessionId) return undefined;
    const db = await this.db();
    return db.get(STORE, clientSessionId);
  }

  async listUnfinished(): Promise<SessionCheckpoint[]> {
    const db = await this.db();
    const all = await db.getAll(STORE);
    return all.filter((cp) => isUnfinished(cp.status)).sort(byUpdatedDesc);
  }

  async markStatus(clientSessionId: string, status: SessionStatus, patch: Partial<SessionCheckpoint> = {}): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    const current = await tx.store.get(clientSessionId);
    if (!current) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new SessionNotFoundError(clientSessionId);
    }
    const next: SessionCheckpoint = {
      ...current,
      ...patch,
      clientSessionId: current.clientSessionId,
      status,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };
    validateCheckpoint(next);
    await tx.store.put(next);
    await tx.done;
  }

  async remove(clientSessionId: string): Promise<void> {
    const db = await this.db();
    await db.delete(STORE, clientSessionId);
  }

  /**
   * Unfinished recordings started more than maxAgeMs ago become `abandoned` with error "expired".
   * Sessions waiting in `processing` are complete recordings (e.g. queued offline) and are never expired.
   */
  async expire(maxAgeMs: number, now: number = Date.now()): Promise<number> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    let changed = 0;
    let cursor = await tx.store.openCursor();
    while (cursor) {
      const cp = cursor.value;
      if (isUnfinished(cp.status) && cp.status !== 'processing' && isExpired(cp, now, maxAgeMs)) {
        await cursor.update({ ...cp, status: 'abandoned', error: 'expired', updatedAt: new Date(now).toISOString() });
        changed++;
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return changed;
  }

  /** Close the connection (tests, teardown). */
  async close(): Promise<void> {
    const p = this.dbPromise;
    this.dbPromise = null;
    if (p) (await p.catch(() => null))?.close();
  }
}

/** Fallback when IndexedDB is unavailable (some private modes): works for this visit only. */
export class MemorySessionStore implements SessionStore {
  private map = new Map<string, SessionCheckpoint>();
  readonly persistent = false;

  async save(checkpoint: SessionCheckpoint): Promise<void> {
    validateCheckpoint(checkpoint);
    this.map.set(checkpoint.clientSessionId, structuredClone(checkpoint));
  }

  async get(clientSessionId: string): Promise<SessionCheckpoint | undefined> {
    const cp = this.map.get(clientSessionId);
    return cp ? structuredClone(cp) : undefined;
  }

  async listUnfinished(): Promise<SessionCheckpoint[]> {
    return [...this.map.values()].filter((cp) => isUnfinished(cp.status)).sort(byUpdatedDesc).map((cp) => structuredClone(cp));
  }

  async markStatus(clientSessionId: string, status: SessionStatus, patch: Partial<SessionCheckpoint> = {}): Promise<void> {
    const current = this.map.get(clientSessionId);
    if (!current) throw new SessionNotFoundError(clientSessionId);
    const next = { ...current, ...structuredClone(patch), clientSessionId, status, updatedAt: patch.updatedAt ?? new Date().toISOString() };
    validateCheckpoint(next);
    this.map.set(clientSessionId, next);
  }

  async remove(clientSessionId: string): Promise<void> {
    this.map.delete(clientSessionId);
  }

  async expire(maxAgeMs: number, now: number = Date.now()): Promise<number> {
    let changed = 0;
    for (const [id, cp] of this.map) {
      if (isUnfinished(cp.status) && cp.status !== 'processing' && isExpired(cp, now, maxAgeMs)) {
        this.map.set(id, { ...cp, status: 'abandoned', error: 'expired', updatedAt: new Date(now).toISOString() });
        changed++;
      }
    }
    return changed;
  }
}
