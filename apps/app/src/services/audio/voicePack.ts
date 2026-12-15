/**
 * Pre-generated ElevenLabs voice-cue pack shipped as static files:
 *   /voice/manifest.json  { model, generatedAt, attribution, voices: [{ key, label, voiceId }], cues: [cueId...] }
 *   /voice/<voiceKey>/<cueId>.mp3
 * No API key is involved in the client. When the manifest is missing or invalid, the pack is simply unavailable.
 */

export interface VoicePackVoice {
  key: string;
  label: string;
  voiceId: string;
}

export interface VoicePackManifest {
  model: string;
  generatedAt: string;
  attribution: string;
  voices: VoicePackVoice[];
  cues: string[];
}

/** Path segments must be plain identifiers (no traversal, no URL syntax). */
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** Validates manifest JSON; returns null when it is not a usable pack. */
export function parseVoicePackManifest(data: unknown): VoicePackManifest | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (!Array.isArray(d.voices) || !Array.isArray(d.cues)) return null;
  const voices: VoicePackVoice[] = [];
  for (const raw of d.voices) {
    if (!raw || typeof raw !== 'object') continue;
    const v = raw as Record<string, unknown>;
    const key = str(v.key, 64);
    if (!key || !SAFE_SEGMENT.test(key)) continue;
    voices.push({ key, label: str(v.label, 80) ?? key, voiceId: str(v.voiceId, 120) ?? '' });
  }
  const cues = d.cues.filter((c): c is string => typeof c === 'string' && SAFE_SEGMENT.test(c));
  if (voices.length === 0 || cues.length === 0) return null;
  return {
    model: str(d.model, 120) ?? '',
    generatedAt: str(d.generatedAt, 60) ?? '',
    attribution: str(d.attribution, 300) ?? 'Voice by ElevenLabs',
    voices,
    cues,
  };
}

function joinBase(base: string, path: string): string {
  return `${base.endsWith('/') ? base : `${base}/`}${path}`;
}

export function voicePackManifestUrl(base: string): string {
  return joinBase(base, 'voice/manifest.json');
}

export function voicePackCueUrl(base: string, voiceKey: string, cueId: string): string | null {
  if (!SAFE_SEGMENT.test(voiceKey) || !SAFE_SEGMENT.test(cueId)) return null;
  return joinBase(base, `voice/${voiceKey}/${cueId}.mp3`);
}

/** Fetches and validates the manifest. Never throws: a missing pack resolves to null. */
export async function loadVoicePackManifest(base: string, fetchFn: typeof fetch = fetch): Promise<VoicePackManifest | null> {
  try {
    const res = await fetchFn(voicePackManifestUrl(base), { cache: 'no-cache' });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    // A static host may answer with the app's HTML for unknown paths; that is "no pack", not an error.
    if (type.includes('text/html')) return null;
    return parseVoicePackManifest(await res.json());
  } catch {
    return null;
  }
}
