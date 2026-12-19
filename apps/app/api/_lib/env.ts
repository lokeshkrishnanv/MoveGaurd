/** Reads AI configuration from environment variables. Values are never logged or returned to clients. */
import { resolveSigningSecret } from './signing.js';

export interface VoiceOption {
  id: string;
  label: string;
}

/**
 * Default allow-list: two ElevenLabs default ("premade") voices. George (JBFqnCBsd6RMkjVDRZzb) is the voice used in
 * the ElevenLabs text-to-speech API reference examples; Sarah (EXAVITQu4vr4xnSDxMaL) is a calm, reassuring default
 * voice. Override with ELEVENLABS_VOICES='[{"id":"...","label":"..."}]'.
 */
export const DEFAULT_VOICES: readonly VoiceOption[] = [
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah (calm)' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'George (warm)' },
];

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_ELEVENLABS_MODEL = 'eleven_flash_v2_5';
/**
 * ELEVENLABS_DAILY_CHAR_CAP default: characters sent to ElevenLabs per UTC day by one function instance (the owner's
 * quota is small and fixed; docs/briefs/app-ai.md). 0 turns runtime speech off.
 */
export const DEFAULT_ELEVENLABS_DAILY_CHAR_CAP = 2_000;
/**
 * GEMINI_DAILY_REQUEST_CAP default: generateContent calls per UTC day by one function instance, retries and
 * compatibility fallbacks included. Well above expected use (an explanation plus a few questions costs a handful of
 * calls) and well below what it costs to matter. 0 turns the coach off.
 */
export const DEFAULT_GEMINI_DAILY_REQUEST_CAP = 500;

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const VOICE_ID_RE = /^[A-Za-z0-9]{8,40}$/;

export interface AiConfig {
  gemini: { apiKey: string; model: string; dailyRequestCap: number } | null;
  elevenlabs: { apiKey: string; modelId: string; voices: VoiceOption[]; dailyCharCap: number } | null;
  signingSecret: string | null;
  adaption: { available: boolean; modelLabel: string | null };
}

/** A whole number of 0 or more (digits only, at most 9); anything else falls back to the default. */
export function parseCap(raw: string | undefined, fallback: number): number {
  const s = (raw ?? '').trim();
  return /^\d{1,9}$/.test(s) ? Number(s) : fallback;
}

export function parseVoices(raw: string | undefined): VoiceOption[] {
  if (!raw || !raw.trim()) return [...DEFAULT_VOICES];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_VOICES];
    const voices: VoiceOption[] = [];
    for (const item of parsed.slice(0, 6)) {
      if (!item || typeof item !== 'object') continue;
      const { id, label } = item as { id?: unknown; label?: unknown };
      if (typeof id !== 'string' || !VOICE_ID_RE.test(id)) continue;
      const cleanLabel = typeof label === 'string' && label.trim() ? label.trim().slice(0, 40) : 'ElevenLabs voice';
      if (!voices.some((v) => v.id === id)) voices.push({ id, label: cleanLabel });
    }
    return voices.length > 0 ? voices : [...DEFAULT_VOICES];
  } catch {
    return [...DEFAULT_VOICES];
  }
}

const clean = (v: string | undefined): string => (v ?? '').trim();

/**
 * Same rule as readInferenceConfig in api/quality-model.ts, so the status never over-promises. Only
 * ADAPTION_INFERENCE_KEY counts: the Adaption platform key is never used as an inference token.
 */
function adaptionConfigured(env: Record<string, string | undefined>): boolean {
  const url = clean(env.ADAPTION_INFERENCE_URL);
  const modelId = clean(env.ADAPTION_MODEL_ID);
  const key = clean(env.ADAPTION_INFERENCE_KEY);
  if (!url || !modelId || !key || modelId.length > 128) return false;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    return u.protocol === 'https:' || (local && u.protocol === 'http:');
  } catch {
    return false;
  }
}

/** Matches MODEL_LABEL in api/quality-model.ts. */
export const ADAPTION_MODEL_LABEL = 'Experimental model trained with Adaption';

export function readConfig(env: Record<string, string | undefined> = process.env): AiConfig {
  const geminiKey = clean(env.GEMINI_API_KEY);
  const geminiModel = MODEL_RE.test(clean(env.GEMINI_MODEL)) ? clean(env.GEMINI_MODEL) : DEFAULT_GEMINI_MODEL;
  const elevenKey = clean(env.ELEVENLABS_API_KEY);
  const elevenModel = MODEL_RE.test(clean(env.ELEVENLABS_MODEL_ID)) ? clean(env.ELEVENLABS_MODEL_ID) : DEFAULT_ELEVENLABS_MODEL;
  const adaptionAvailable = adaptionConfigured(env);
  const adaptionLabel = clean(env.ADAPTION_MODEL_LABEL).slice(0, 80);
  return {
    gemini: geminiKey
      ? { apiKey: geminiKey, model: geminiModel, dailyRequestCap: parseCap(env.GEMINI_DAILY_REQUEST_CAP, DEFAULT_GEMINI_DAILY_REQUEST_CAP) }
      : null,
    elevenlabs: elevenKey
      ? {
          apiKey: elevenKey,
          modelId: elevenModel,
          voices: parseVoices(env.ELEVENLABS_VOICES),
          dailyCharCap: parseCap(env.ELEVENLABS_DAILY_CHAR_CAP, DEFAULT_ELEVENLABS_DAILY_CHAR_CAP),
        }
      : null,
    signingSecret: resolveSigningSecret(env),
    adaption: { available: adaptionAvailable, modelLabel: adaptionAvailable ? adaptionLabel || ADAPTION_MODEL_LABEL : null },
  };
}
