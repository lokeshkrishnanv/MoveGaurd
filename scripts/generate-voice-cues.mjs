#!/usr/bin/env node
/**
 * Generates the ElevenLabs voice-cue pack: one MP3 per catalogued cue (packages/core/data/cues.json) for two voices,
 * written to apps/app/public/voice/<voiceKey>/<cueId>.mp3, plus apps/app/public/voice/manifest.json
 * ({ model, generatedAt, attribution, voices: [{ key, label, voiceId }], cues: [cueId...] }).
 * The app plays these static files (works offline and in device-only mode; no key in the browser).
 *
 * Usage:
 *   node scripts/generate-voice-cues.mjs --dry-run      # plan only, no key needed, writes nothing
 *   node scripts/generate-voice-cues.mjs                # generate missing files (skips existing ones)
 *   node scripts/generate-voice-cues.mjs --force        # regenerate everything
 *   options: --only <cueId,cueId>  --concurrency <n> (default 2)
 *
 * Device-only cues (`"pack": false` in cues.json, e.g. rest_over) are not part of the pack: the app speaks them with
 * the device voice, so recording them would only spend ElevenLabs credits. They are skipped unless named with --only.
 * To move one into the pack, remove its `"pack": false` first (otherwise the app keeps using the device voice and the
 * manifest does not list it), then run with --only <cueId>.
 *
 * Env (process env first, then D:\MoveGuardData\secrets\moveguard.env if it exists; values are never printed):
 *   ELEVENLABS_API_KEY (required unless --dry-run), ELEVENLABS_MODEL_ID (default eleven_flash_v2_5),
 *   ELEVENLABS_VOICES (optional JSON [{"id","label","key"?}], first two are used).
 * The manifest lists only pack cues that exist for every voice. Afterwards scripts/build-ai-data.mjs is run so
 * /api/ai-status reports the pack.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const VOICE_DIR = join(repoRoot, 'apps', 'app', 'public', 'voice');
export const SECRETS_FILE = 'D:\\MoveGuardData\\secrets\\moveguard.env';
export const ATTRIBUTION = 'Voice by ElevenLabs';
export const DEFAULT_MODEL = 'eleven_flash_v2_5';

/** Must match DEFAULT_VOICES in apps/app/api/_lib/env.ts (same ids, so pack and live speech sound alike). */
export const DEFAULT_PACK_VOICES = [
  { key: 'sarah', label: 'Sarah (calm)', voiceId: 'EXAVITQu4vr4xnSDxMaL' },
  { key: 'george', label: 'George (warm)', voiceId: 'JBFqnCBsd6RMkjVDRZzb' },
];

const VOICE_SETTINGS = { stability: 0.6, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 0.95 };

// ── Pure helpers (unit-tested, no network) ─────────────────────────────────

export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'voice';
}

/**
 * Two voices for the pack (a calm coaching voice and an alternative): those in ELEVENLABS_VOICES (JSON) first,
 * topped up from the defaults. Unique keys and ids. A configured voice keeps its default key/label when it is one.
 */
export function resolvePackVoices(raw) {
  let parsed = [];
  try {
    parsed = raw && String(raw).trim() ? JSON.parse(raw) : [];
  } catch {
    parsed = [];
  }
  const out = [];
  const add = (v) => {
    if (out.length < 2 && !out.some((o) => o.key === v.key || o.voiceId === v.voiceId)) out.push(v);
  };
  for (const item of Array.isArray(parsed) ? parsed : []) {
    if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9]{8,40}$/.test(item.id)) continue;
    const known = DEFAULT_PACK_VOICES.find((d) => d.voiceId === item.id);
    if (known) {
      add({ ...known });
      continue;
    }
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 40) : 'ElevenLabs voice';
    add({ key: slug(typeof item.key === 'string' && item.key ? item.key : label.split(/[\s(]/)[0]), label, voiceId: item.id });
  }
  for (const d of DEFAULT_PACK_VOICES) add({ ...d });
  return out;
}

export function loadCues(root = repoRoot) {
  const data = JSON.parse(readFileSync(join(root, 'packages', 'core', 'data', 'cues.json'), 'utf8'));
  return (data.cues ?? []).filter((c) => /^[a-z0-9_]{1,64}$/.test(c.id) && typeof c.text === 'string' && c.text.trim());
}

/** True for cues the recorded pack covers; `"pack": false` marks a device-voice-only cue. */
export function isPackCue(cue) {
  return cue.pack !== false;
}

/**
 * Cues to generate: with `only`, exactly the named cues (naming a device-only cue is the explicit request to record
 * it); otherwise every pack cue. `skipped` lists the device-only cues left out.
 */
export function cuesToGenerate(cues, only) {
  if (only?.length) return { cues: cues.filter((c) => only.includes(c.id)), skipped: [] };
  return { cues: cues.filter(isPackCue), skipped: cues.filter((c) => !isPackCue(c)).map((c) => c.id) };
}

export const cuePath = (outDir, voiceKey, cueId) => join(outDir, voiceKey, `${cueId}.mp3`);

const fileOk = (p) => existsSync(p) && statSync(p).size > 0;

/** One job per (voice, cue) whose file is missing (or all, with force). */
export function planJobs({ cues, voices, outDir, force = false, exists = fileOk }) {
  const jobs = [];
  for (const voice of voices) {
    for (const cue of cues) {
      const path = cuePath(outDir, voice.key, cue.id);
      if (force || !exists(path)) jobs.push({ voice, cue, path });
    }
  }
  return jobs;
}

/** True for MP3 data: an ID3v2 tag or an MPEG audio frame sync. */
export function isMp3(bytes) {
  if (!bytes || bytes.length < 4) return false;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  return bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
}

/** Cue ids that have a file for every voice (catalogue order). */
export function completeCueIds({ cues, voices, outDir, exists = fileOk }) {
  return cues.filter((c) => voices.every((v) => exists(cuePath(outDir, v.key, c.id)))).map((c) => c.id);
}

export function buildManifest({ model, voices, cueIds, generatedAt = new Date().toISOString() }) {
  return {
    model,
    generatedAt,
    attribution: ATTRIBUTION,
    voices: voices.map((v) => ({ key: v.key, label: v.label, voiceId: v.voiceId })),
    cues: [...cueIds],
  };
}

export function writeManifest(outDir, manifest) {
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, 'manifest.json');
  writeFileSync(`${path}.tmp`, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  renameSync(`${path}.tmp`, path);
  return path;
}

/** Loads KEY=VALUE pairs into process.env without overriding non-empty values. Never prints values. */
export function loadEnvFile(path, env = process.env) {
  if (!existsSync(path)) return false;
  const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (value && !env[m[1]]) env[m[1]] = value;
  }
  return true;
}

// ── Network (only when run for real) ───────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Looks the voice up; a scoped key without voices_read cannot, so that case is "unverified" (checked by synthesis). */
async function checkVoice(apiKey, voiceId) {
  const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
    headers: { 'xi-api-key': apiKey },
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, name: typeof body.name === 'string' ? body.name : '?' };
  if (res.status === 401 && body?.detail?.status === 'missing_permissions') return { ok: true, name: '(unverified: key has no voices_read permission)' };
  return { ok: false, status: res.status };
}

async function synthesize(apiKey, model, voiceId, text) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    let res;
    try {
      res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model, voice_settings: VOICE_SETTINGS }),
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      if (attempt === 4) throw new Error(`network error (${err?.name ?? 'error'})`);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('audio/')) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!isMp3(bytes)) throw new Error('response is not MP3 audio');
      return bytes;
    }
    let code = '';
    if ((res.headers.get('content-type') ?? '').includes('json')) {
      const body = await res.json().catch(() => null);
      code = typeof body?.detail?.code === 'string' ? body.detail.code : typeof body?.detail?.status === 'string' ? body.detail.status : '';
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await sleep(1500 * 2 ** attempt);
      continue;
    }
    throw new Error(`ElevenLabs HTTP ${res.status}${code ? ` ${code}` : ''}`);
  }
  throw new Error('unreachable');
}

async function runPool(items, concurrency, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv = process.argv.slice(2)) {
  const dryRun = argv.includes('--dry-run');
  const force = argv.includes('--force');
  const only = argValue(argv, '--only')?.split(',').map((s) => s.trim()).filter(Boolean);
  const concurrency = Math.min(4, Math.max(1, Number(argValue(argv, '--concurrency') ?? 2) || 2));

  const loaded = loadEnvFile(SECRETS_FILE);
  const apiKey = (process.env.ELEVENLABS_API_KEY ?? '').trim();
  const model = /^[a-z0-9._-]{1,64}$/i.test(process.env.ELEVENLABS_MODEL_ID ?? '') ? process.env.ELEVENLABS_MODEL_ID : DEFAULT_MODEL;
  const voices = resolvePackVoices(process.env.ELEVENLABS_VOICES);
  const { cues, skipped } = cuesToGenerate(loadCues(), only);
  const jobs = planJobs({ cues, voices, outDir: VOICE_DIR, force });
  const chars = jobs.reduce((n, j) => n + j.cue.text.length, 0);

  console.log(`voice pack: ${cues.length} cues x ${voices.length} voices (${voices.map((v) => `${v.key}=${v.voiceId}`).join(', ')}), model ${model}`);
  if (skipped.length) console.log(`skipping ${skipped.length} device-voice-only cue(s) ("pack": false): ${skipped.join(', ')}`);
  const namedDeviceOnly = cues.filter((c) => !isPackCue(c)).map((c) => c.id);
  if (namedDeviceOnly.length) {
    console.log(`note: ${namedDeviceOnly.join(', ')} ${namedDeviceOnly.length === 1 ? 'is' : 'are'} marked "pack": false; generating because named with --only. The app keeps using the device voice (and the manifest leaves ${namedDeviceOnly.length === 1 ? 'it' : 'them'} out) until the flag is removed from cues.json.`);
  }
  console.log(`secrets file ${loaded ? 'found' : 'not found'}; API key ${apiKey ? 'present' : 'missing'}`);
  console.log(`${jobs.length} file(s) to generate (${chars} characters); ${cues.length * voices.length - jobs.length} already present`);
  if (dryRun) {
    for (const j of jobs.slice(0, 5)) console.log(`  would write ${j.path}`);
    if (jobs.length > 5) console.log(`  ... and ${jobs.length - 5} more`);
    console.log('dry run: nothing written');
    return 0;
  }
  if (jobs.length > 0 && !apiKey) {
    console.error('ELEVENLABS_API_KEY is not set (env or secrets file). Re-run when it is, or use --dry-run.');
    return 2;
  }

  // Verify each voice (lookup, then one real synthesis) before spending credits on the rest.
  const usable = [];
  for (const v of voices) {
    if (!jobs.some((j) => j.voice.key === v.key)) {
      usable.push(v);
      continue;
    }
    const check = await checkVoice(apiKey, v.voiceId);
    if (!check.ok) {
      console.error(`voice ${v.key} (${v.voiceId}) is not available to this key (HTTP ${check.status}); skipping it.`);
      continue;
    }
    console.log(`voice ${v.key}: ${v.voiceId} -> ${check.name}`);
    usable.push(v);
  }
  if (usable.length === 0) {
    console.error('No usable voice. Set ELEVENLABS_VOICES to voices this key can use.');
    return 3;
  }

  let failures = 0;
  const writeJob = (job, bytes) => {
    mkdirSync(dirname(job.path), { recursive: true });
    writeFileSync(`${job.path}.tmp`, bytes);
    renameSync(`${job.path}.tmp`, job.path);
  };
  const probed = new Set();
  for (const v of [...usable]) {
    const first = jobs.find((j) => j.voice.key === v.key);
    if (!first) continue;
    try {
      writeJob(first, await synthesize(apiKey, model, v.voiceId, first.cue.text));
      probed.add(first);
      console.log(`  probe ok: ${v.key}/${first.cue.id}.mp3`);
    } catch (err) {
      failures += 1;
      console.error(`  probe failed for voice ${v.key}: ${err.message}; skipping this voice.`);
      usable.splice(usable.indexOf(v), 1);
    }
  }
  const remaining = jobs.filter((j) => !probed.has(j) && usable.includes(j.voice));

  await runPool(remaining, concurrency, async (job, i) => {
    try {
      const bytes = await synthesize(apiKey, model, job.voice.voiceId, job.cue.text);
      writeJob(job, bytes);
      console.log(`  [${i + 1}/${remaining.length}] ${job.voice.key}/${job.cue.id}.mp3 (${bytes.length} bytes)`);
    } catch (err) {
      failures += 1;
      console.error(`  [${i + 1}/${remaining.length}] ${job.voice.key}/${job.cue.id} failed: ${err.message}`);
    }
  });

  const packCues = loadCues().filter(isPackCue);
  const cueIds = completeCueIds({ cues: packCues, voices: usable, outDir: VOICE_DIR });
  if (cueIds.length > 0) {
    const path = writeManifest(VOICE_DIR, buildManifest({ model, voices: usable, cueIds }));
    console.log(`manifest: ${path} (${cueIds.length}/${packCues.length} pack cues complete for all voices)`);
  } else {
    console.log('no complete cues yet: manifest not written');
  }
  const { buildAiData } = await import('./build-ai-data.mjs');
  buildAiData();
  console.log('refreshed apps/app/api/_lib/ai-data.generated.ts');
  return failures > 0 ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`voice pack failed: ${err?.message ?? err}`);
      process.exit(1);
    },
  );
}
