/** Session persistence contract for capture → processing hand-off and recovery (docs/ARCHITECTURE.md §4–§5). */
import type { SessionCheckpoint, SessionStatus } from '@moveguard/core';

export interface SaveOptions {
  /**
   * Resuming a stored session: the `writerId` it was stored with (null when it had none). The resumed page's first
   * write takes the session over only if no other page wrote it in the meantime.
   */
  takeOverFrom?: string | null;
}

export interface SessionStore {
  /**
   * Upsert a checkpoint (atomic per session; read-check-write). Throws SessionConflictError instead of overwriting a
   * finished, processing or discarded session, a session another page took over, or another account's session.
   */
  save(checkpoint: SessionCheckpoint, options?: SaveOptions): Promise<void>;
  /** The session, or undefined when it is missing or belongs to another account. */
  get(clientSessionId: string): Promise<SessionCheckpoint | undefined>;
  /** Sessions in setup/ready/recording/paused/interrupted/processing, newest first (current account only). */
  listUnfinished(): Promise<SessionCheckpoint[]>;
  /** Unfinished sessions plus recordings whose analysis failed, newest first (current account only). */
  listRecoverable(): Promise<SessionCheckpoint[]>;
  markStatus(clientSessionId: string, status: SessionStatus, patch?: Partial<SessionCheckpoint>): Promise<void>;
  remove(clientSessionId: string): Promise<void>;
  /** Mark sessions older than maxAgeMs as abandoned (frames dropped); returns how many changed. */
  expire(maxAgeMs: number): Promise<number>;
  /** Delete every stored session (any account) the predicate selects; returns how many were deleted. */
  purge(shouldRemove: (checkpoint: SessionCheckpoint) => boolean): Promise<number>;
}

/** Sessions older than this must restart (protocol requirement). */
export const SESSION_MAX_AGE_MS = 72 * 60 * 60 * 1000;
