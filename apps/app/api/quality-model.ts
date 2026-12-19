/**
 * POST /api/quality-model — Vercel Node.js function (web-standard handler). Owned by the adaption-train agent.
 *
 * MoveGuard's experimental movement-quality model, trained with Adaption AutoScientist on real UI-PRMD
 * motion-capture data (docs/ml/ADAPTION_MODEL.md). The app sends its on-device squat features (numbers only);
 * this function validates them, renders EXACTLY the instruction text used for training (port of
 * ml/adaption/uiprmd_adaption/render.py, kept identical by shared golden fixtures), calls the served model
 * through an OpenAI-compatible chat-completions endpoint, parses the JSON label and returns a
 * QualityModelResult with a plain-language caveat.
 *
 * Configuration (environment only, never logged or returned):
 *   ADAPTION_INFERENCE_URL  base URL of the endpoint serving the trained adapter, e.g. https://host/v1
 *   ADAPTION_MODEL_ID       model id at that endpoint (e.g. the LoRA name given to vLLM --lora-modules)
 *   ADAPTION_INFERENCE_KEY  bearer token for that endpoint only. The Adaption platform key (ADAPTION_API_KEY) controls
 *                           the whole Adaption account and is never sent here: Adaption does not host inference for
 *                           trained checkpoints, so the endpoint is always another server.
 * Missing configuration -> 503 not_configured, so the UI hides the feature.
 *
 * Self-contained on purpose (no imports): it deploys beside a prebuilt static site.
 */

// ───────────────────────────── rendering (parity with render.py) ─────────────────────────────

export type ProfileName = 'full' | 'camera_front' | 'camera_side';
interface Part {
  key: string;
  prefix: string;
  unit: string;
  decimals: number;
}

const DEG = ' deg';
const DEG_S = ' deg/s';
const SEC = ' s';
const LL = ' leg lengths';
const PCT = '%';
const lr = (base: string, unit: string, decimals: number): Part[] => [
  { key: `${base}_l`, prefix: 'L', unit, decimals },
  { key: `${base}_r`, prefix: 'R', unit, decimals },
];

export const GROUPS: ReadonlyArray<readonly [string, readonly Part[]]> = [
  ['duration', [{ key: 'duration_s', prefix: '', unit: SEC, decimals: 1 }]],
  ['knee flexion range', lr('knee_flex_range', DEG, 0)],
  ['hip flexion range', lr('hip_flex_range', DEG, 0)],
  ['peak knee flexion speed', lr('knee_flex_vel_peak', DEG_S, 0)],
  ['pelvis vertical range', [{ key: 'pelvis_drop_ll', prefix: '', unit: LL, decimals: 2 }]],
  ['trunk inclination', [
    { key: 'trunk_incl_peak', prefix: 'peak', unit: DEG, decimals: 0 },
    { key: 'trunk_incl_range', prefix: 'range', unit: DEG, decimals: 0 },
  ]],
  ['knee-to-ankle separation ratio at peak knee flexion', [{ key: 'knee_ankle_sep_ratio', prefix: '', unit: '', decimals: 2 }]],
  ['max stance width', [{ key: 'stance_width_ll', prefix: '', unit: LL, decimals: 2 }]],
  ['max stance length', [{ key: 'stance_length_ll', prefix: '', unit: LL, decimals: 2 }]],
  ['ankle lift', [
    { key: 'ankle_lift_l_ll', prefix: 'L', unit: LL, decimals: 2 },
    { key: 'ankle_lift_r_ll', prefix: 'R', unit: LL, decimals: 2 },
  ]],
  ['shoulder elevation range', lr('shoulder_elev_range', DEG, 0)],
  ['arm elevation plane', lr('arm_plane', DEG, 0)],
  ['mean elbow flexion', lr('elbow_flex_mean', DEG, 0)],
  ['asymmetry', [
    { key: 'knee_asym_pct', prefix: 'knee', unit: PCT, decimals: 0 },
    { key: 'hip_asym_pct', prefix: 'hip', unit: PCT, decimals: 0 },
    { key: 'shoulder_asym_pct', prefix: 'shoulder', unit: PCT, decimals: 0 },
  ]],
  ['smoothness (log dimensionless jerk)', [{ key: 'ldlj', prefix: '', unit: '', decimals: 1 }]],
];

const ALL_KEYS = GROUPS.flatMap(([, parts]) => parts.map((p) => p.key));
const CAMERA_COMMON = ['duration_s', 'knee_flex_range_l', 'knee_flex_range_r', 'pelvis_drop_ll', 'knee_asym_pct'];
export const PROFILES: Readonly<Record<ProfileName, { title: string; keys: readonly string[] }>> = {
  full: { title: 'full motion-capture feature set', keys: ALL_KEYS },
  camera_front: { title: 'camera-compatible subset, front view', keys: [...CAMERA_COMMON, 'knee_ankle_sep_ratio'] },
  camera_side: { title: 'camera-compatible subset, side view', keys: [...CAMERA_COMMON, 'trunk_incl_peak'] },
};

/** Round half away from zero with integer arithmetic (identical to render.fmt_number in Python). */
export function fmtNumber(x: number | null | undefined, decimals: number): string {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 'n/a';
  const scaled = Math.floor(Math.abs(x) * 10 ** decimals + 0.5);
  let s = String(scaled);
  if (decimals > 0) {
    s = s.padStart(decimals + 1, '0');
    s = `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
  }
  return x < 0 && scaled !== 0 ? `-${s}` : s;
}

export function renderInstruction(features: Readonly<Record<string, number | null | undefined>>, profile: ProfileName): string {
  const spec = PROFILES[profile];
  const keys = new Set(spec.keys);
  const groups: string[] = [];
  for (const [label, parts] of GROUPS) {
    const rendered: string[] = [];
    for (const p of parts) {
      if (!keys.has(p.key)) continue;
      const value = fmtNumber(features[p.key], p.decimals);
      const text = value === 'n/a' ? value : value + p.unit;
      rendered.push(p.prefix ? `${p.prefix} ${text}` : text);
    }
    if (rendered.length > 0) groups.push(`${label} ${rendered.join(', ')}`);
  }
  return `Classify the exercise and the form of this movement repetition from its features (${spec.title}): ${groups.join('; ')}.`;
}

// ───────────────────────────── output parsing ─────────────────────────────

export const EXERCISE_LABELS = [
  'm01 deep squat', 'm02 hurdle step', 'm03 inline lunge', 'm04 side lunge', 'm05 sit to stand',
  'm06 standing active straight leg raise', 'm07 standing shoulder abduction', 'm08 standing shoulder extension',
  'm09 standing shoulder internal-external rotation', 'm10 standing shoulder scaption',
] as const;
const FORMS = ['correct', 'incorrect'] as const;

export interface ModelLabel {
  exercise: (typeof EXERCISE_LABELS)[number];
  form: (typeof FORMS)[number];
}

/** First flat JSON object with a valid exercise + form pair, or null (same rule as render.parse_response). */
export function parseModelOutput(text: unknown): ModelLabel | null {
  if (typeof text !== 'string') return null;
  for (const match of text.matchAll(/\{[^{}]*\}/g)) {
    try {
      const obj: unknown = JSON.parse(match[0]);
      if (!obj || typeof obj !== 'object') continue;
      const { exercise, form } = obj as { exercise?: unknown; form?: unknown };
      if ((EXERCISE_LABELS as readonly unknown[]).includes(exercise) && (FORMS as readonly unknown[]).includes(form)) {
        return { exercise: exercise as ModelLabel['exercise'], form: form as ModelLabel['form'] };
      }
    } catch {
      // not JSON: keep scanning
    }
  }
  return null;
}

// ───────────────────────────── input validation ─────────────────────────────

/** Accepted on-device squat features and generous physical bounds (values outside are rejected, not clipped). */
export const INPUT_BOUNDS: Readonly<Record<string, readonly [number, number]>> = {
  duration_s: [0.2, 20],
  knee_flex_range_l: [0, 180],
  knee_flex_range_r: [0, 180],
  pelvis_drop_ll: [0, 2],
  knee_asym_pct: [0, 1000],
  knee_ankle_sep_ratio: [0, 10],
  trunk_incl_peak: [0, 180],
};
const MAX_BODY_BYTES = 2048;

export interface QualityModelInput {
  view: 'frontal' | 'sagittal';
  features: Record<string, number | null>;
}

export type Validation = { ok: true; value: QualityModelInput; profile: ProfileName } | { ok: false; message: string };

export function validateInput(body: unknown): Validation {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, message: 'Body must be a JSON object.' };
  const { view, features, ...rest } = body as { view?: unknown; features?: unknown };
  if (Object.keys(rest).length > 0) return { ok: false, message: 'Unknown fields in body.' };
  if (view !== 'frontal' && view !== 'sagittal') return { ok: false, message: 'view must be "frontal" or "sagittal".' };
  const profile: ProfileName = view === 'frontal' ? 'camera_front' : 'camera_side';
  if (!features || typeof features !== 'object' || Array.isArray(features)) return { ok: false, message: 'features must be an object.' };
  const allowed = new Set(PROFILES[profile].keys);
  const clean: Record<string, number | null> = {};
  for (const [key, value] of Object.entries(features as Record<string, unknown>)) {
    if (!allowed.has(key)) return { ok: false, message: 'features contains a field that is not used for this view.' };
    if (value === null) {
      clean[key] = null;
      continue;
    }
    const bounds = INPUT_BOUNDS[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || !bounds || value < bounds[0] || value > bounds[1]) {
      return { ok: false, message: 'features must be finite numbers within physical ranges (or null).' };
    }
    clean[key] = value;
  }
  const hasKnee = typeof clean.knee_flex_range_l === 'number' || typeof clean.knee_flex_range_r === 'number';
  if (!hasKnee || typeof clean.pelvis_drop_ll !== 'number') {
    return { ok: false, message: 'At least one knee flexion value and the squat depth are required.' };
  }
  return { ok: true, value: { view, features: clean }, profile };
}

// ───────────────────────────── result mapping ─────────────────────────────

export const MODEL_LABEL = 'Experimental model trained with Adaption';
const CAVEAT =
  'Experimental research model: trained on lab motion-capture recordings of 10 healthy adults (UI-PRMD) and applied here to ' +
  'phone-camera estimates, which measure the body differently. It can be wrong, it is not a diagnosis and it is not part of your risk result.';
const CAVEAT_UNCERTAIN =
  'The model did not recognise this recording as a deep squat, so it gives no form label. ' +
  'It was trained on lab motion-capture data from 10 healthy adults and can be wrong; it is not part of your risk result.';

export interface QualityModelResultBody {
  label: 'likely_correct' | 'likely_incorrect' | 'uncertain';
  modelLabel: string;
  caveat: string;
}

export function toResult(parsed: ModelLabel): QualityModelResultBody {
  if (parsed.exercise !== 'm01 deep squat') return { label: 'uncertain', modelLabel: MODEL_LABEL, caveat: CAVEAT_UNCERTAIN };
  return { label: parsed.form === 'correct' ? 'likely_correct' : 'likely_incorrect', modelLabel: MODEL_LABEL, caveat: CAVEAT };
}

// ───────────────────────────── HTTP plumbing ─────────────────────────────

const BASE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function fail(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, headers);
}

export interface InferenceConfig {
  url: string;
  modelId: string;
  apiKey: string;
}

/**
 * Reads configuration; an http:// URL is only accepted for localhost (development). The bearer token is
 * ADAPTION_INFERENCE_KEY only, never the Adaption platform key.
 */
export function readInferenceConfig(env: Record<string, string | undefined>): InferenceConfig | null {
  const url = (env.ADAPTION_INFERENCE_URL ?? '').trim().replace(/\/+$/, '');
  const modelId = (env.ADAPTION_MODEL_ID ?? '').trim();
  const apiKey = (env.ADAPTION_INFERENCE_KEY ?? '').trim();
  if (!url || !modelId || !apiKey || modelId.length > 128) return null;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
  } catch {
    return null;
  }
  return { url, modelId, apiKey };
}

/** Sliding-window limiter (per instance, in memory): per client and global. */
export function createLimiter(limit: number, windowMs: number, maxKeys = 5000) {
  const hits = new Map<string, number[]>();
  return (key: string, now: number = Date.now()): { ok: true } | { ok: false; retryAfterSec: number } => {
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - recent[0]!)) / 1000)) };
    }
    recent.push(now);
    if (!hits.has(key) && hits.size >= maxKeys) hits.delete(hits.keys().next().value as string);
    hits.set(key, recent);
    return { ok: true };
  };
}

const defaultPerClient = createLimiter(20, 60_000);
const defaultGlobal = createLimiter(300, 60_000);

async function readBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!type.startsWith('application/json')) return { ok: false, response: fail(415, 'unsupported_media_type', 'Send JSON (Content-Type: application/json).') };
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, response: fail(413, 'too_large', 'Request body is too large.') };
  if (!request.body) return { ok: false, response: fail(400, 'bad_request', 'Request body is required.') };
  let text: string;
  try {
    // Stream with a hard cap so a body without Content-Length cannot exhaust memory.
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, response: fail(413, 'too_large', 'Request body is too large.') };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.byteLength;
    }
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, response: fail(400, 'bad_request', 'Could not read the request body.') };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: fail(400, 'bad_request', 'Request body must be valid JSON.') };
  }
}

function clientKey(request: Request): string {
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real.slice(0, 64);
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || 'unknown';
}

export interface QualityModelDeps {
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  perClient?: ReturnType<typeof createLimiter>;
  global?: ReturnType<typeof createLimiter>;
  timeoutMs?: number;
}

export async function handleQualityModel(request: Request, deps: QualityModelDeps): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Method not allowed.', { Allow: 'POST' });
  if (request.headers.get('sec-fetch-site') === 'cross-site') return fail(403, 'forbidden', 'Cross-site requests are not allowed.');
  const config = readInferenceConfig(deps.env);
  if (!config) return fail(503, 'not_configured', 'The experimental quality model is not configured on this deployment.');

  // The client's own limit applies to every request; the shared window only to valid requests that will call the
  // model, so one client cannot use it up with requests that are refused anyway.
  const perClient = deps.perClient ?? defaultPerClient;
  const global = deps.global ?? defaultGlobal;
  const tooMany = (retryAfterSec: number): Response =>
    fail(429, 'rate_limited', 'Too many requests. Please wait a moment and try again.', { 'Retry-After': String(retryAfterSec) });
  const own = perClient(clientKey(request));
  if (!own.ok) return tooMany(own.retryAfterSec);

  const body = await readBody(request);
  if (!body.ok) return body.response;
  const input = validateInput(body.value);
  if (!input.ok) return fail(400, 'bad_request', input.message);
  const shared = global('all');
  if (!shared.ok) return tooMany(shared.retryAfterSec);

  const instruction = renderInstruction(input.value.features, input.profile);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 15_000);
  let content: unknown;
  try {
    const res = await (deps.fetchImpl ?? fetch)(`${config.url}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.modelId, messages: [{ role: 'user', content: instruction }], temperature: 0, max_tokens: 48 }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn('[quality-model] upstream_error', JSON.stringify({ status: res.status }));
      return fail(502, 'upstream_unavailable', 'The quality model is unavailable right now.');
    }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    content = data.choices?.[0]?.message?.content;
  } catch (err) {
    const timedOut = (err as { name?: string } | null)?.name === 'AbortError';
    console.warn('[quality-model] upstream_failure', JSON.stringify({ timeout: timedOut }));
    return timedOut ? fail(504, 'timeout', 'The quality model took too long to answer.') : fail(502, 'upstream_unavailable', 'The quality model is unavailable right now.');
  } finally {
    clearTimeout(timer);
  }
  const parsed = parseModelOutput(content);
  if (!parsed) {
    console.warn('[quality-model] invalid_output', '{}');
    return fail(502, 'invalid_output', 'The quality model returned an unusable answer.');
  }
  return json(toResult(parsed));
}

export function POST(request: Request): Promise<Response> {
  return handleQualityModel(request, { env: process.env });
}

export function GET(): Response {
  return fail(405, 'method_not_allowed', 'Method not allowed.', { Allow: 'POST' });
}
