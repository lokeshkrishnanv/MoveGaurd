/**
 * Minimal Gemini REST client (generateContent, structured JSON output). No SDK, so the function stays dependency-free.
 * Never logs prompts, outputs or the key. Sampling parameters are not sent (ignored or rejected by current models).
 */
import type { GeminiContent } from './coach-prompt.js';

/** `over_budget`: MoveGuard's own daily call budget refused the call before it was sent. */
export type GeminiFailure = 'timeout' | 'network' | 'rate_limited' | 'http' | 'blocked' | 'truncated' | 'bad_json' | 'empty' | 'over_budget';
export type GeminiResult =
  | { ok: true; data: unknown; modelVersion: string | null }
  | { ok: false; reason: GeminiFailure; status?: number };

export interface GeminiRequest {
  apiKey: string;
  model: string;
  systemInstruction: string;
  contents: GeminiContent[];
  responseSchema: Record<string, unknown>;
  timeoutMs: number;
  maxOutputTokens?: number;
  fetchImpl?: typeof fetch;
  /** Called before every generateContent request, fallbacks included; returning false stops before it is sent. */
  beforeRequest?: () => boolean | Promise<boolean>;
}

const BASE = 'https://generativelanguage.googleapis.com';
const SAFETY = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'].map(
  (category) => ({ category, threshold: 'BLOCK_MEDIUM_AND_ABOVE' }),
);

interface Variant {
  version: 'v1beta' | 'v1';
  thinking: boolean;
  schema: boolean;
}

export function buildBody(req: GeminiRequest, v: Variant): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: req.systemInstruction }] },
    contents: req.contents,
    generationConfig: {
      responseMimeType: 'application/json',
      ...(v.schema ? { responseSchema: req.responseSchema } : {}),
      maxOutputTokens: req.maxOutputTokens ?? 2048,
      ...(v.thinking ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
    },
    safetySettings: SAFETY,
  };
}

/** Extracts the JSON answer from a generateContent response body. */
export function parseGenerateResponse(body: unknown): GeminiResult {
  const b = (body ?? {}) as {
    candidates?: { finishReason?: string; content?: { parts?: { text?: unknown; thought?: unknown }[] } }[];
    promptFeedback?: { blockReason?: string };
    modelVersion?: unknown;
  };
  const cand = b.candidates?.[0];
  if (!cand) return { ok: false, reason: b.promptFeedback?.blockReason ? 'blocked' : 'empty' };
  const finish = cand.finishReason ?? 'STOP';
  if (finish === 'MAX_TOKENS') return { ok: false, reason: 'truncated' };
  if (finish !== 'STOP') return { ok: false, reason: 'blocked' };
  const text = (cand.content?.parts ?? [])
    .filter((p) => p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  if (!text) return { ok: false, reason: 'empty' };
  try {
    const modelVersion = typeof b.modelVersion === 'string' && /^[\w.-]{1,64}$/.test(b.modelVersion) ? b.modelVersion : null;
    return { ok: true, data: JSON.parse(text) as unknown, modelVersion };
  } catch {
    return { ok: false, reason: 'bad_json' };
  }
}

/** The request variant that last worked for each model, so a compatibility fallback is not repeated on every call. */
const workingVariant = new Map<string, Variant>();

/** Forgets the remembered variants (tests). */
export function resetGeminiVariants(): void {
  workingVariant.clear();
}

/**
 * Calls generateContent. Compatibility fallbacks (each at most once, only on the matching error):
 * 404 → retry on the v1 API; 400 mentioning thinking → retry without thinkingConfig; 400 mentioning the schema →
 * retry without responseSchema (the server-side validator still enforces the shape). The variant that worked is
 * remembered for the model, so later calls start from it.
 */
export async function generateJson(req: GeminiRequest): Promise<GeminiResult> {
  const doFetch = req.fetchImpl ?? fetch;
  const deadline = Date.now() + req.timeoutMs;
  const variant: Variant = { ...(workingVariant.get(req.model) ?? { version: 'v1beta', thinking: true, schema: true }) };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 250) return { ok: false, reason: 'timeout' };
    if (req.beforeRequest && !(await req.beforeRequest())) return { ok: false, reason: 'over_budget' };
    let res: Response;
    try {
      res = await doFetch(`${BASE}/${variant.version}/models/${encodeURIComponent(req.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': req.apiKey },
        body: JSON.stringify(buildBody(req, variant)),
        signal: AbortSignal.timeout(remaining),
      });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      return { ok: false, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network' };
    }
    if (res.ok) {
      workingVariant.set(req.model, { ...variant });
      try {
        return parseGenerateResponse(await res.json());
      } catch {
        return { ok: false, reason: 'bad_json' };
      }
    }
    const detail = res.status === 400 || res.status === 404 ? await res.text().catch(() => '') : '';
    if (res.status === 404 && variant.version === 'v1beta') {
      variant.version = 'v1';
      continue;
    }
    if (res.status === 400 && variant.thinking && /thinking/i.test(detail)) {
      variant.thinking = false;
      continue;
    }
    if (res.status === 400 && variant.schema && /response_?schema|schema/i.test(detail)) {
      variant.schema = false;
      continue;
    }
    if (res.status === 429) return { ok: false, reason: 'rate_limited', status: 429 };
    return { ok: false, reason: 'http', status: res.status };
  }
  return { ok: false, reason: 'http' };
}
