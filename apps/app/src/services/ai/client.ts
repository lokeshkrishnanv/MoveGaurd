/**
 * Browser client for the same-origin AI functions (/api/ai-status, /api/coach, /api/tts). No keys live here.
 * Every call has a timeout; failures become AiError kinds so the UI can keep its on-device template text.
 */
import type { AssessmentRecord, ErrorTagId, Side } from '@moveguard/core';
import { COACH_CLIENT_LIMITS, toCoachInput } from './coach-input';
import { AiError, type AiErrorKind, type AiService, type AiStatus, type CoachAnswer, type CoachExplanation } from './types';

export const AI_TIMEOUTS = { statusMs: 6_000, coachMs: 32_000, ttsMs: 25_000 } as const;
/** How long an "unreachable" status is remembered before the next getStatus() tries again. */
const UNREACHABLE_TTL_MS = 30_000;
/** Spoken coach text kept in memory per page session, so replaying it needs no request (and no ElevenLabs credits). */
const AUDIO_CACHE_ENTRIES = 8;

export const UNREACHABLE_STATUS: AiStatus = {
  gemini: { available: false, model: null },
  elevenlabs: { available: false, voices: [], cuePack: false },
  adaption: { available: false, modelLabel: null },
  unreachable: true,
};

export interface AiServiceOptions {
  /** Origin/prefix for the functions; default '' (same origin). */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /**
   * false when the page is known to be served without the functions (a local static preview): getStatus()
   * then reports "unreachable" without a request, so no 404 is logged. Default true.
   */
  probe?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.length <= max ? v : null);

export function normalizeStatus(body: unknown): AiStatus {
  if (!isObj(body)) return UNREACHABLE_STATUS;
  const g = isObj(body.gemini) ? body.gemini : {};
  const e = isObj(body.elevenlabs) ? body.elevenlabs : {};
  const a = isObj(body.adaption) ? body.adaption : {};
  const voices = Array.isArray(e.voices)
    ? e.voices
        .filter(isObj)
        .map((v) => ({ id: str(v.id, 64) ?? '', label: str(v.label, 60) ?? 'ElevenLabs voice' }))
        .filter((v) => v.id)
        .slice(0, 6)
    : [];
  return {
    gemini: { available: g.available === true, model: str(g.model, 80) },
    elevenlabs: { available: e.available === true && voices.length > 0, voices, cuePack: e.cuePack === true },
    adaption: { available: a.available === true, modelLabel: str(a.modelLabel, 120) },
    unreachable: false,
  };
}

function parseExplanation(body: unknown): CoachExplanation {
  if (!isObj(body) || typeof body.summary !== 'string' || !Array.isArray(body.observations) || !Array.isArray(body.nextSteps)) {
    throw new AiError('invalid_output', 'The AI coach returned an unexpected answer.');
  }
  // Speech is optional: the server leaves it out when the summary is too long to speak.
  const speakable = typeof body.speechText === 'string' && typeof body.speechSig === 'string' && body.speechText !== '' && body.speechSig !== '';
  const observations: CoachExplanation['observations'] = [];
  // A pattern found on both sides often comes back with the same sentence twice; show each sentence once.
  const seen = new Set<string>();
  for (const o of body.observations.filter(isObj)) {
    if (typeof o.tagId !== 'string' || typeof o.text !== 'string') continue;
    const key = o.text.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const side: Side | undefined = o.side === 'left' ? 'left' : o.side === 'right' ? 'right' : undefined;
    observations.push({ tagId: o.tagId as ErrorTagId, ...(side ? { side } : {}), text: o.text });
  }
  return {
    summary: body.summary,
    observations,
    nextSteps: body.nextSteps.filter((s): s is string => typeof s === 'string'),
    model: str(body.model, 80) ?? 'gemini',
    speechText: speakable ? (body.speechText as string) : '',
    speechSig: speakable ? (body.speechSig as string) : '',
  };
}

function parseAnswer(body: unknown): CoachAnswer {
  if (!isObj(body) || typeof body.answer !== 'string' || typeof body.declined !== 'boolean') {
    throw new AiError('invalid_output', 'The AI coach returned an unexpected answer.');
  }
  const speechSig = str(body.speechSig);
  const coachSig = str(body.coachSig);
  return {
    answer: body.answer,
    model: str(body.model, 80) ?? 'gemini',
    ...(speechSig ? { speechSig } : {}),
    ...(coachSig ? { coachSig } : {}),
    declined: body.declined,
  };
}

/** Key for a signed answer: the question and the answer, with whitespace collapsed the same way on both sides. */
const turnKey = (question: string, answer: string): string => `${question.replace(/\s+/g, ' ').trim()}\u0000${answer.replace(/\s+/g, ' ').trim()}`;
/** Signed answers remembered per page session (a conversation has at most a few). */
const COACH_SIG_ENTRIES = 24;

/** Maps an error response (JSON envelope {error:{code,message}} or anything else) to an AiError. */
export async function errorFromResponse(res: Response): Promise<AiError> {
  let code = '';
  let message = '';
  if ((res.headers.get('content-type') ?? '').includes('application/json')) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: unknown; message?: unknown } } | null;
    code = str(body?.error?.code, 40) ?? '';
    message = str(body?.error?.message, 200) ?? '';
  } else {
    // e.g. a static host without the functions (local preview): not an AI error, the feature just is not here.
    return new AiError('unavailable', 'The AI coach is available on the hosted app.');
  }
  let kind: AiErrorKind = 'unavailable';
  if (res.status === 429 || code === 'rate_limited') kind = 'rate_limited';
  else if (res.status === 413 || code === 'too_large') kind = 'too_large';
  else if (code === 'invalid_output') kind = 'invalid_output';
  else if (res.status === 504 || code === 'timeout') kind = 'network';
  return new AiError(kind, message || 'The AI coach is unavailable right now.');
}

export function createAiService(options: AiServiceOptions = {}): AiService {
  const base = (options.baseUrl ?? '').replace(/\/+$/, '');
  const doFetch: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  let status: { value: Promise<AiStatus>; expires: number } | null = null;
  const explanations = new Map<string, Promise<CoachExplanation>>();
  const audio = new Map<string, Promise<Blob>>();
  const coachSigs = new Map<string, string>();

  async function call(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await doFetch(`${base}${path}`, { ...init, signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
    } catch {
      throw new AiError('network', controller.signal.aborted ? 'The AI coach took too long to respond.' : 'Could not reach the AI coach. Check your connection.');
    } finally {
      clearTimeout(timer);
    }
  }

  async function postJson(path: string, body: unknown): Promise<unknown> {
    const res = await call(
      path,
      { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) },
      AI_TIMEOUTS.coachMs,
    );
    if (!res.ok) throw await errorFromResponse(res);
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
      throw new AiError('unavailable', 'The AI coach is available on the hosted app.');
    }
    try {
      return await res.json();
    } catch {
      throw new AiError('invalid_output', 'The AI coach returned an unexpected answer.');
    }
  }

  async function fetchSpeech(text: string, sig: string, voiceId?: string): Promise<Blob> {
    const res = await call(
      '/api/tts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, sig, ...(voiceId ? { voiceId } : {}) }),
      },
      AI_TIMEOUTS.ttsMs,
    );
    if (!res.ok) throw await errorFromResponse(res);
    if (!(res.headers.get('content-type') ?? '').startsWith('audio/')) {
      throw new AiError('unavailable', 'Speech is available on the hosted app.');
    }
    const blob = await res.blob();
    if (blob.size === 0) throw new AiError('unavailable', 'Speech is unavailable right now.');
    return blob.type.startsWith('audio/') ? blob : new Blob([blob], { type: 'audio/mpeg' });
  }

  async function fetchStatus(): Promise<AiStatus> {
    if (options.probe === false) return UNREACHABLE_STATUS;
    try {
      const res = await call('/api/ai-status', { method: 'GET', headers: { Accept: 'application/json' } }, AI_TIMEOUTS.statusMs);
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return UNREACHABLE_STATUS;
      return normalizeStatus(await res.json());
    } catch {
      return UNREACHABLE_STATUS;
    }
  }

  return {
    getStatus(): Promise<AiStatus> {
      if (!status || status.expires <= now()) {
        const value = fetchStatus();
        status = { value, expires: Number.POSITIVE_INFINITY };
        void value.then((s) => {
          if (s.unreachable && status?.value === value) status.expires = now() + UNREACHABLE_TTL_MS;
        });
      }
      return status.value;
    },

    explain(record: AssessmentRecord, routineExerciseIds: string[] = []): Promise<CoachExplanation> {
      const input = toCoachInput(record, routineExerciseIds);
      const key = `${record.id}|${input.routineExerciseIds.join(',')}|${input.painReported}`;
      const cached = explanations.get(key);
      if (cached) return cached;
      const pending = postJson('/api/coach', { mode: 'explain', assessment: input }).then(parseExplanation);
      explanations.set(key, pending);
      if (explanations.size > 20) explanations.delete(explanations.keys().next().value as string);
      pending.catch(() => explanations.delete(key));
      return pending;
    },

    async ask(record, question, history): Promise<CoachAnswer> {
      const q = question.replace(/\s+/g, ' ').trim();
      if (!q) throw new AiError('invalid_output', 'Type a question first.');
      if (q.length > COACH_CLIENT_LIMITS.questionChars) {
        throw new AiError('too_large', `Questions can be up to ${COACH_CLIENT_LIMITS.questionChars} characters.`);
      }
      const recent = history
        .filter((t) => (t.role === 'user' || t.role === 'coach') && typeof t.text === 'string' && t.text.trim())
        .slice(-COACH_CLIENT_LIMITS.historyTurns);
      const turns = recent.map((t, i) => {
        const text = t.text.trim().slice(0, COACH_CLIENT_LIMITS.historyTextChars);
        if (t.role === 'user') return { role: t.role, text };
        // The server uses an earlier answer only with its signature; without one it is left out.
        const asked = recent[i - 1];
        const sig = t.sig || (asked?.role === 'user' ? coachSigs.get(turnKey(asked.text, t.text)) : undefined);
        return sig ? { role: t.role, text, sig } : { role: t.role, text };
      });
      const answer = parseAnswer(await postJson('/api/coach', { mode: 'ask', assessment: toCoachInput(record), question: q, history: turns }));
      if (answer.coachSig) {
        coachSigs.set(turnKey(q, answer.answer), answer.coachSig);
        while (coachSigs.size > COACH_SIG_ENTRIES) coachSigs.delete(coachSigs.keys().next().value as string);
      }
      return answer;
    },

    speak(text: string, sig: string, voiceId?: string): Promise<Blob> {
      // Replays and double presses reuse the same audio; failures are not kept.
      const key = `${voiceId ?? ''}\n${text}`;
      const cached = audio.get(key);
      if (cached) {
        audio.delete(key);
        audio.set(key, cached);
        return cached;
      }
      const pending = fetchSpeech(text, sig, voiceId);
      audio.set(key, pending);
      while (audio.size > AUDIO_CACHE_ENTRIES) audio.delete(audio.keys().next().value as string);
      pending.catch(() => {
        if (audio.get(key) === pending) audio.delete(key);
      });
      return pending;
    },
  };
}
