/** Session persistence contract for capture → processing hand-off and recovery (docs/ARCHITECTURE.md §4–§5). */
import type { SessionCheckpoint, SessionStatus } from '@moveguard/core';

export interface SessionStore {
  /** Upsert a checkpoint (atomic per session). */
  save(checkpoint: SessionCheckpoint): Promise<void>;
  get(clientSessionId: string): Promise<SessionCheckpoint | undefined>;
  /** Sessions in setup/ready/recording/paused/interrupted/processing, newest first. */
  listUnfinished(): Promise<SessionCheckpoint[]>;
  markStatus(clientSessionId: string, status: SessionStatus, patch?: Partial<SessionCheckpoint>): Promise<void>;
  remove(clientSessionId: string): Promise<void>;
  /** Mark sessions older than maxAgeMs as abandoned; returns how many changed. */
  expire(maxAgeMs: number): Promise<number>;
}

/** Sessions older than this must restart (protocol requirement). */
export const SESSION_MAX_AGE_MS = 72 * 60 * 60 * 1000;
