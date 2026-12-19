/**
 * The person's "Continue" on the AI coach notice (what the optional AI coach sends, and to whom), remembered in this
 * browser so the notice is shown once. It is tied to the Privacy Policy version, so a material change asks again.
 * The key starts with `mg-`, so "Delete all my data" removes it; Settings can also forget it.
 */
import { PRIVACY_VERSION } from '../../config';

export const AI_COACH_ACK_KEY = 'mg-ai-coach-ack';

export interface AiCoachAck {
  /** Privacy Policy version the notice described */
  version: string;
  acceptedAt: string;
}

// Used only when this browser blocks storage, so the notice is not repeated on every press in this tab.
let memoryAck: AiCoachAck | null = null;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isAck(value: unknown): value is AiCoachAck {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.version === 'string' && typeof v.acceptedAt === 'string' && !Number.isNaN(Date.parse(v.acceptedAt));
}

/** The remembered choice for the current Privacy Policy version, or null when the notice should be shown. */
export function readAiCoachAck(): AiCoachAck | null {
  let value: unknown = memoryAck;
  const store = storage();
  if (store) {
    try {
      const raw = store.getItem(AI_COACH_ACK_KEY);
      value = raw ? JSON.parse(raw) : null;
    } catch {
      value = memoryAck;
    }
  }
  return isAck(value) && value.version === PRIVACY_VERSION ? value : null;
}

export function hasAiCoachAck(): boolean {
  return readAiCoachAck() !== null;
}

export function recordAiCoachAck(now: Date = new Date()): AiCoachAck {
  const ack: AiCoachAck = { version: PRIVACY_VERSION, acceptedAt: now.toISOString() };
  memoryAck = ack;
  try {
    storage()?.setItem(AI_COACH_ACK_KEY, JSON.stringify(ack));
  } catch {
    // Storage blocked: remembered for this tab only.
  }
  return ack;
}

/** Forget the choice: the notice is shown again before the next AI coach request. */
export function clearAiCoachAck(): void {
  memoryAck = null;
  try {
    storage()?.removeItem(AI_COACH_ACK_KEY);
  } catch {
    // ignore
  }
}
