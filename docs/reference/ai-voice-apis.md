# AI and voice APIs: reference for MoveGuard

Covers ElevenLabs TTS (server proxy), Gemini via `google-genai` (server), and the browser APIs used for voice, audio and interruption handling: Web Speech, Web Audio, Page Lifecycle, MediaStreamTrack, Battery, and power hints.

**How this was verified (2026-12-14):**
- **ElevenLabs:** official docs fetched as Markdown (`elevenlabs.io/docs/<page>.md`). The request shape was replayed through an httpx mock transport.
- **Gemini:**
  - Docs at `aistudio.google.com/docs/*`, which is where `ai.google.dev/gemini-api/docs/*` now redirects.
  - The wheel source of **`google-genai` 3.9.0**.
  - A full offline `generate_content` round trip through a mock transport (`.agent-builds/research-platform/examples/py/verify_python.py`, results in `out/python-verify.json`).
- **Browser:**
  - The TypeScript 7.0 `lib.dom.d.ts`, the Web Speech spec, MDN pages, and MDN browser-compat-data (main branch).
  - Probes in headless Chrome 158 on Windows (`scripts/platform-probe.mjs`, `scripts/autoplay-probe.mjs`).
  - Snippets type-checked in `examples/src/web-platform.ts`.
- Items marked **(unverified)** were not exercised.

---

## 1. ElevenLabs text-to-speech (server side only)

The key is a secret. The browser never calls ElevenLabs. `POST /v1/tts` on our API synthesises only catalogued cue IDs with allow-listed voices.

**Endpoint**: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}`.
Regional hosts: `api.us.elevenlabs.io`, `api.eu.residency.elevenlabs.io`, `api.in.residency.elevenlabs.io`, `api.sg.residency.elevenlabs.io`.

| Part | Value |
|---|---|
| Headers | `xi-api-key: <ELEVENLABS_API_KEY>`, `Content-Type: application/json`, `Accept: audio/mpeg` |
| Query `output_format` | default **`mp3_44100_128`**. Allowed: `mp3_22050_32 mp3_24000_48 mp3_44100_32 mp3_44100_64 mp3_44100_96 mp3_44100_128 mp3_44100_192 opus_48000_{32,64,96,128,192} pcm_{8000,16000,22050,24000,32000,44100,48000} wav_{16000,22050,24000,32000,44100} ulaw_8000 alaw_8000`. 192 kbps MP3 needs Creator tier or above; 44.1 kHz PCM/WAV needs Pro or above |
| Query `enable_logging` | default `true`. `false` gives zero-retention mode, **enterprise only** |
| Query `optimize_streaming_latency` | deprecated, don't send |
| Body `text` | required |
| Body `model_id` | default `eleven_multilingual_v2` |
| Body `language_code` | ISO 639-1. Ignored or unsupported for `multilingual_v2` |
| Body `voice_settings` | `stability` (0.5), `similarity_boost` (0.75), `style` (0), `use_speaker_boost` (true), `speed` (1.0). These override the stored voice settings for this request |
| Body, other | `seed` (0–4294967295, best effort), `previous_text`/`next_text`, `apply_text_normalization` (`auto` default, `on`, `off`), `pronunciation_dictionary_locators` (≤ 3), `audio_effects` |
| 200 response | the audio bytes (`audio/mpeg` for MP3) |

**Models** (models page, 2026-12-14):

| `model_id` | Notes |
|---|---|
| `eleven_v4` | most expressive, 90+ languages |
| `eleven_v4_turbo` | expressive real-time, about 100 ms median |
| `eleven_v3` | expressive, 70+ languages, 5,000-character limit |
| `eleven_v3_conversational` | about 165 ms |
| `eleven_multilingual_v2` | **API default**. Stable, 29 languages, 10,000-character limit |
| `eleven_flash_v2_5` | about 100 ms, 32 languages, 40,000-character limit, *"50% lower price per character"* |
| `eleven_flash_v2` | English only |

`eleven_turbo_v2_5` and `eleven_turbo_v2` are deprecated: *"We recommend using the Flash models over Turbo models in all use cases."*

MoveGuard cues are short and fixed, and each `(voice, cue, model)` is synthesised once and cached. Default `ELEVENLABS_MODEL_ID=eleven_flash_v2_5` (cheap and fast) or `eleven_multilingual_v2` (most stable). Keep it configurable.

**Voices**: `GET https://api.elevenlabs.io/v2/voices`.
- Query: `page_size` (≤ 100, default 10), `next_page_token`, `search`, `voice_type`, `category` (`premade`, …), `voice_ids` (≤ 100).
- Response: `{voices[], has_more, total_count, next_page_token}`. The old "get all voices" docs page now resolves to this v2 listing.
- MoveGuard serves its **allow-list from env** (`ELEVENLABS_VOICES`), not a live listing.

**Errors**: the body is `{"detail": {"type", "code", "message", "request_id", "param", "status"(legacy)}}`. Request validation can also return 422 `{"detail": [ValidationError…]}`.

| `type` | HTTP | Relevant `code`s |
|---|---|---|
| `validation_error` / `invalid_request` | 400 | `text_too_long`, `empty_text`, `invalid_voice_settings`, `invalid_voice_id`, `invalid_output_format`, `unsupported_model` |
| `authentication_error` | 401 | `invalid_api_key`, `missing_api_key` |
| `payment_required` | 402 | `insufficient_credits` |
| `authorization_error` | 403 | `voice_access_denied`, `model_access_denied`, `feature_not_available`. A key with an IP allowlist also returns 403 for other IPs |
| `not_found` | 404 | `voice_not_found`, `model_not_found` |
| `rate_limit_error` | 429 | `rate_limit_exceeded` (back off exponentially), `concurrent_limit_exceeded` (wait for in-flight requests), `system_busy` |
| `internal_error` / `service_unavailable` | 500 / 503 | `internal_error`, `service_unavailable`, `maintenance` |

**Concurrency** (plan: Multilingual v2 / Flash): Free 2/4, Starter 3/6, Creator 5/10, Pro 10/20, Scale and Business 15/30.
- Requests beyond the limit are queued, typically adding about 50 ms, or get a 429.
- Response headers `current-concurrent-requests` and `maximum-concurrent-requests` show the usage.
- An HTTP request counts for its whole duration.

Proxy sketch (httpx; request shape verified through a mock transport):
```python
import httpx

ELEVEN_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
_client = httpx.Client(timeout=httpx.Timeout(15.0, connect=3.0))   # reuse one client (connection pooling)

class TtsUnavailable(Exception): ...

def synthesize(voice_id: str, text: str, model_id: str, api_key: str) -> bytes:
    try:
        r = _client.post(ELEVEN_URL.format(voice_id=voice_id), params={"output_format": "mp3_44100_128"},
                         headers={"xi-api-key": api_key, "accept": "audio/mpeg"},
                         json={"text": text, "model_id": model_id, "voice_settings": {"stability": 0.5, "similarity_boost": 0.75}})
    except httpx.HTTPError as exc:                 # timeouts, DNS, TLS
        raise TtsUnavailable("network") from exc
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("audio/"):
        code = (r.json().get("detail") or {}).get("code") if r.headers.get("content-type", "").startswith("application/json") else None
        raise TtsUnavailable(f"upstream {r.status_code} {code}")   # log status + code + request_id only; never the key
    return r.content
# API mapping: every upstream failure → 503 service_unavailable (no upstream body to the client); no key → 503 not_configured.
# Cache in-process with an LRU keyed (voice_id, cue_id, model_id); cues never change at runtime.
```
Privacy: ElevenLabs keeps request history by default (logging on), and zero retention is enterprise-only. Send **only catalogued cue text**, never user data.

## 2. Gemini with `google-genai` 3.9.0 (server side only)

The package needs **Python ≥ 3.11**. Dependencies include `pydantic>=2.12.5`, `httpx2>=2,<3` (a separate distribution from `httpx`, so it does not conflict with firebase-admin's `httpx==0.28.1`), `google-auth`, and `tenacity`.

### 2.1 Client, timeouts, retries (verified in source)
```python
from google import genai
from google.genai import errors, types

client = genai.Client(
    api_key=settings.GEMINI_API_KEY,     # if omitted: env GOOGLE_API_KEY, else GEMINI_API_KEY (GOOGLE_API_KEY wins; warns if both)
    http_options=types.HttpOptions(
        timeout=12_000,                  # MILLISECONDS (SDK divides by 1000)
        retry_options=types.HttpRetryOptions(attempts=2),  # default is NO retries; when enabled retries 408/429/500/502/503/504/529
    ),
)
# client.close() or `with genai.Client(...) as client:`; async variant: client.aio.models.generate_content(...)
```
- `HttpOptions` fields: `base_url`, `api_version`, `headers`, `timeout`, `retry_options`, `client_args`, `httpx_client`, and `extra_body`.
- `HttpRetryOptions` fields: `attempts` (default 5 when the object is given), `initial_delay` (1 s), `max_delay` (60 s), `exp_base` (2), `jitter` (1), and `http_status_codes`.

### 2.2 Structured explanation call (verified through a mock round trip)
```python
from typing import Literal
from pydantic import BaseModel, Field

class Observation(BaseModel):
    tagId: str
    side: Literal["left", "right", "both"] | None = None
    text: str = Field(max_length=280)

class Explanation(BaseModel):
    summary: str = Field(max_length=600)
    observations: list[Observation] = Field(max_length=6)
    nextSteps: list[str] = Field(max_length=4)

config = types.GenerateContentConfig(
    system_instruction=SYSTEM_PROMPT,                 # grounded: only the provided tags/measurements, no diagnosis
    response_mime_type="application/json",
    response_schema=Explanation,                      # or response_json_schema=<JSON Schema dict> (never both)
    max_output_tokens=1024,                           # caps thinking + answer on thinking models
    thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
)

def explain(facts_json: str) -> Explanation | None:
    try:
        resp = client.models.generate_content(model=settings.GEMINI_MODEL, contents=facts_json, config=config)
    except errors.APIError as exc:          # ClientError (4xx, e.g. 429 RESOURCE_EXHAUSTED) / ServerError (5xx)
        log.warning("gemini_failed", extra={"code": exc.code, "status": exc.status})  # never log prompt/output
        return None
    except Exception:                        # transport errors/timeouts propagate as httpx/httpx2 exceptions
        return None
    parsed = resp.parsed                     # Explanation instance — or None (bad JSON, schema mismatch, blocked)
    if not isinstance(parsed, Explanation):
        return None
    return parsed                            # then run the ANALYSIS_SPEC §11 validator; any failure → template
```
Verified behaviour:
- The request goes to `POST https://generativelanguage.googleapis.com/v1/models/<model>:generateContent` with an **`x-goog-api-key`** header.
- The body keys are `contents`, `systemInstruction`, `generationConfig{responseMimeType, responseSchema, maxOutputTokens, thinkingConfig}`, and `safetySettings`.
- The pydantic schema is converted for you:
  - `Literal` becomes `enum`;
  - `| None` becomes `nullable: true`;
  - `Field(max_length)` on str becomes `max_length` and on list becomes `max_items`;
  - `property_ordering` follows the field order;
  - `required` lists the fields that have no default.

  These are *generation hints*. **Always re-validate**, because constraints are not guaranteed.
- **`resp.parsed` is set only when the text validates against the pydantic model. On invalid JSON or a validation error it is silently `None`** (no exception).
- A blocked prompt gives `parsed=None`, `text=None`, and `resp.prompt_feedback.block_reason == BlockedReason.SAFETY`.
- Also check `resp.candidates[0].finish_reason`. `FinishReason.MAX_TOKENS` means the answer was truncated; treat it as a failure. Other values include `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT`, and `SPII`.
- **Sampling parameters**: per the docs, *"Gemini 4 and Gemini 3.6+ models ignore custom values for `temperature`, `top_p`, and `top_k` and return deprecation warning headers."* For Gemini 4, out-of-range values are a 400. **Don't send them.** The `temperature` field still exists in `GenerateContentConfig`.
- `safety_settings=[types.SafetySetting(category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold=types.HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE)]` is optional:
  - categories include `HARASSMENT`, `HATE_SPEECH`, `SEXUALLY_EXPLICIT`, `DANGEROUS_CONTENT`, and `CIVIC_INTEGRITY` (each prefixed `HARM_CATEGORY_`);
  - thresholds are `BLOCK_LOW_AND_ABOVE`, `BLOCK_MEDIUM_AND_ABOVE`, `BLOCK_ONLY_HIGH`, `BLOCK_NONE`, and `OFF`.

  Our own validator (banned diagnostic language, grounded numbers) is the real control.
- The docs now lead with the **Interactions API** (`client.interactions.create(...)`, which has a `store` flag). The Gemini 4 Hydrogen page states it is *"available … across both GenerateContent and the Interactions API"*. Use stateless `generate_content`. If you ever use Interactions, pass `store=False`.

### 2.3 Model IDs (docs fetched 2026-12-14; IDs confirmed from the raw page)
| ID | Status | Notes |
|---|---|---|
| `gemini-4-hydrogen` | Stable (Nov 2026) | Docs: *"For any new projects, use our latest models: Gemini 4 Hydrogen or 3.5 Flash-Lite."* 1M context. Thinking defaults to **high**; levels `low`/`medium`/`high`/`xhigh`. Structured outputs supported |
| `gemini-3.5-flash-lite` | Stable (Jul 2026) | *"fastest, most cost-effective 3.5 model"*. Thinking defaults to **minimal** (`minimal`/`low`/`medium`/`high`). Structured outputs supported |
| `gemini-3.8-flash`, `gemini-3.6-flash` | Stable, previous generation | |
| `gemini-4-carbon`, `gemini-4-neon` | listed with no badge | strongest reasoning / faster frontier |
| `gemini-4-argon` | **Deprecated** | from 2026-12-15 requests route to `gemini-4-carbon` |
| `gemini-2.5-flash`, `gemini-2.5-pro` | Deprecated | requests route automatically to `gemini-3.5-flash-lite` and `gemini-3.8-flash` respectively. `gemini-2.5-flash-lite` is restricted to previous 2.5 users |
| `gemini-2.0-flash(-lite)`, `gemini-3-pro-preview`, `gemini-3.1-flash-lite-preview` | Shut down | |

Recommendation:
- `GEMINI_MODEL=gemini-3.5-flash-lite` for low latency and cost on a short grounded JSON task.
- The quality option is `gemini-4-hydrogen` with `thinking_level=LOW`.
- Keep it env-configurable. Treat 404, unknown model, and any `APIError` as "use template explanations".
- Model availability changes quickly; re-check the models page before release.

**Data use**: the pricing tables mark the free tier as *"Used to improve our products: Yes"* and the paid tier as *"No"*. Production must use a billing-enabled key. Send only derived tags and measurements, never identity data, and never log prompts or outputs.

## 3. Speech synthesis (device-voice fallback)

The TS 7 lib.dom has full `SpeechSynthesis*` types.
```ts
speechSynthesis.getVoices(): SpeechSynthesisVoice[]   // may be [] until 'voiceschanged' (Chrome)
speechSynthesis.speak(u) / cancel() /* clears current + queue */ / pause() / resume(); .speaking .pending .paused
new SpeechSynthesisUtterance(text); u.voice, u.lang, u.volume (0–1), u.rate (0.1–10), u.pitch (0–2)
u.onstart / onend / onerror (SpeechSynthesisErrorEvent.error: 'audio-busy'|'audio-hardware'|'canceled'|'interrupted'|
  'invalid-argument'|'language-unavailable'|'network'|'not-allowed'|'synthesis-failed'|'synthesis-unavailable'|'text-too-long'|'voice-unavailable')
```
```ts
export function loadVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = (): void => { clearTimeout(timer); synth.removeEventListener('voiceschanged', done); resolve(synth.getVoices()); };
    const timer = setTimeout(done, timeoutMs);
    synth.addEventListener('voiceschanged', done);
  });
}
/** Prefer localService voices: remote voices send the text to a vendor service. */
export function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const base = lang.split('-')[0];
  const sameLang = voices.filter((v) => v.lang === lang || v.lang.startsWith(`${base}-`));
  return sameLang.find((v) => v.localService) ?? sameLang[0] ?? null;
}
export function speakDeviceVoice(text: string, voice: SpeechSynthesisVoice | null, volume: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.volume = Math.min(1, Math.max(0, volume));
    u.onend = () => resolve();
    u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? resolve() : reject(new Error(e.error)));
    window.speechSynthesis.speak(u);
  });
}
```
- Observed on Chrome 158 headless (Windows): 12 voices, all `Microsoft …` with `localService: true`.
- Voices with `localService: false` (e.g. Chrome's network "Google …" voices) process the text remotely. Our cue text is not personal, but prefer local voices anyway and say so in settings.
- User activation: the headless probe spoke at load **without** a gesture, but Chrome has deprecated activation-less `speak()` and other browsers differ. Speak the first cue from the "unlock" gesture, and treat `error === 'not-allowed'` as "needs unlock".

## 4. Speech recognition (push-to-talk voice commands)

**Support** (MDN BCD):

| Feature | Chrome | Firefox | Safari |
|---|---|---|---|
| unprefixed `SpeechRecognition` | 139+ (`webkitSpeechRecognition` still exists; both present in Chrome 158) | 160+ | 14.1+ as `webkitSpeechRecognition` only |
| `processLocally`, `SpeechRecognition.available()`, `.install()` | 139+ desktop, **not Chrome Android** | 160+ | no |
| `phrases` | 142+ | — | — |

Edge mirrors Chrome. The TS 7 lib.dom declares the event and result types but **not** `SpeechRecognition` itself. Use the ambient declarations from `.agent-builds/research-platform/examples/src/platform-globals.d.ts`.
- **Do not name the `.d.ts` like an existing `.ts` module** (`web-platform.d.ts` next to `web-platform.ts`), or TypeScript silently ignores it.

Spec IDL (current):
- Attributes: `lang`, `continuous` (false), `interimResults` (false), `maxAlternatives` (1), `processLocally` (false), `phrases`, `unspokenPunctuation`, and the deprecated no-op `grammars`.
- Methods: `start(audioTrack?)`, `stop()`, `abort()`. Statics: `available(options)` → `"unavailable"|"downloadable"|"downloading"|"available"` and `install(options)` → `Promise<boolean>`, with `options = { langs: string[]; processLocally?: boolean; quality?: 'command'|'dictation'|'conversation' }`. `quality` is newer, and Chrome support is **unverified**.
- Events: `audiostart`, `soundstart`, `speechstart`, `speechend`, `soundend`, `audioend`, `result`, `nomatch`, `error`, `start`, `end`.
- Error codes: `no-speech`, `aborted`, `audio-capture`, `network`, `not-allowed`, `service-not-allowed`, `language-not-supported`, `phrases-not-supported`.

**Privacy (must be shown to the user):**
- The spec says: *"When processLocally is false (the default), user speech data might be sent to a remote server for processing."*
- MDN says: *"On some browsers, speech recognition uses a server-based recognition engine by default. Your audio is sent to a web service for recognition processing, so recognition won't work offline unless you require on-device recognition using `processLocally`."*
- Chrome's default is that server-based path. This is implied by Chromium's Intent to Ship for the on-device API, whose stated purpose is *"allowing websites to ensure that neither audio nor transcribed speech are sent to a third-party service for processing"*. No official Chrome statement naming the server was found.
- Label the default `browser_service` and require the one-time opt-in.
- With `processLocally = true`, recognition **must** run on the device, or it fails with an error instead of falling back to a server.

**On-device flow:**
- `available({ langs: ['en-US'], processLocally: true })` returns **`"downloadable"` even when the pack is installed** until this site has called `install()`. The spec mandates this as "download masking", to stop fingerprinting.
- `install()` *"both requires and consumes transient activation"* when it would start a download, may prompt, and resolves `true`/`false`. Language packs can be large, so explain this first.
- Both statics are gated by the Permissions-Policy feature `on-device-speech-recognition` (default `self`). When blocked, `available()` resolves `"unavailable"` and `install()` rejects with `NotAllowedError`.
- Observed in Chrome 158 headless: local `"downloadable"`, remote `"available"`.

```ts
export function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}
export async function onDeviceStatus(lang: string): Promise<SpeechRecognitionAvailabilityStatus | 'unsupported'> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor || typeof Ctor.available !== 'function') return 'unsupported';
  try { return await Ctor.available({ langs: [lang], processLocally: true }); } catch { return 'unavailable'; }
}
export async function installOnDevicePack(lang: string): Promise<boolean> {   // call from a click handler
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor || typeof Ctor.install !== 'function') return false;
  try { return await Ctor.install({ langs: [lang], processLocally: true }); } catch { return false; }
}
export type ListenOutcome = { transcript: string; confidence: number } | { error: string };
export function listenOnce(lang: string, processLocally: boolean, timeoutMs = 5000): Promise<ListenOutcome> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return Promise.resolve({ error: 'unsupported' });
  const rec = new Ctor();
  rec.lang = lang; rec.continuous = false; rec.interimResults = false; rec.maxAlternatives = 3;
  if (processLocally) rec.processLocally = true;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (o: ListenOutcome): void => { if (!settled) { settled = true; clearTimeout(timer); resolve(o); } };
    const timer = setTimeout(() => { rec.abort(); finish({ error: 'timeout' }); }, timeoutMs);
    rec.onresult = (ev) => { const alt = ev.results[0]?.[0]; finish(alt ? { transcript: alt.transcript, confidence: alt.confidence } : { error: 'no-match' }); };
    rec.onerror = (ev) => finish({ error: ev.error });
    rec.onend = () => finish({ error: 'no-speech' });
    rec.start();                       // first start() shows the microphone permission prompt
  });
}
```
Error handling:

| `error` | Show |
|---|---|
| `not-allowed` | mic permission denied: how to re-enable it |
| `audio-capture` | no or disconnected microphone |
| `no-speech`, `timeout` | "Didn't catch that" |
| `network` | the speech service is unreachable (server mode only) |
| `service-not-allowed`, `language-not-supported` | not available on this device: offer the buttons |
| `aborted` | ignore |

Never use `continuous = true`. Always pair voice commands with on-screen buttons.

## 5. Audio output: autoplay, unlock, playback, device changes

- **`HTMLMediaElement.play()` without user activation rejects with `NotAllowedError`.** Inside a click it resolves. Verified with `--autoplay-policy=user-gesture-required`.
- Per Chrome's autoplay policy, an `AudioContext` created before any gesture starts `"suspended"`, and you must call `resume()` from a gesture. The headless probe did not reproduce the suspended start, so build the unlock flow anyway.
- `navigator.userActivation.isActive`/`.hasBeenActive` are present in Chrome. `navigator.getAutoplayPolicy()` exists in Firefox 112+ only.
- `AudioContext.state` is `"suspended"|"running"|"closed"|"interrupted"` (TS 7 lib). `"interrupted"` (calls, Siri, other apps taking audio focus) is supported in Safari and in Chrome 136+.

```ts
let audioCtx: AudioContext | null = null;
export async function unlockAudio(): Promise<AudioContext> {          // run inside a click/keydown/pointerup handler
  audioCtx ??= new AudioContext();
  if (audioCtx.state !== 'running') await audioCtx.resume();
  const silent = audioCtx.createBufferSource();                        // prime the output path (iOS)
  silent.buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
  silent.connect(audioCtx.destination);
  silent.start();
  return audioCtx;
}
/** decodeAudioData detaches the ArrayBuffer it receives: pass a copy of cached bytes. */
export async function playCue(ctx: AudioContext, mp3: ArrayBuffer, volume: number, signal?: AbortSignal): Promise<void> {
  const buffer = await ctx.decodeAudioData(mp3.slice(0));
  if (signal?.aborted) return;
  const gain = ctx.createGain(); gain.gain.value = volume; gain.connect(ctx.destination);
  const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(gain);
  await new Promise<void>((resolve) => {
    source.onended = () => resolve();
    signal?.addEventListener('abort', () => source.stop(), { once: true });
    source.start();
  });
  source.disconnect(); gain.disconnect();
}
```
**Output device changes (Bluetooth headphones and similar):** no event says "my output disappeared".

| API | Support |
|---|---|
| `navigator.mediaDevices` `devicechange` | Chrome 57, **Chrome Android 132+**, Safari 11, Firefox 52 |
| `enumerateDevices()` `audiooutput` entries | labels only after a media permission grant |
| `HTMLMediaElement.setSinkId` | Chrome 49 desktop, Firefox 116, Safari 18.4. Not Chrome Android |
| `AudioContext.setSinkId`/`sinkId`/`sinkchange` | Chrome 110+ only. Missing from TS 7 lib.dom: see the ambient file |
| `selectAudioOutput()` | Firefox 116 only |

Strategy (matches the coach brief): on `devicechange`, on an AudioContext `statechange` to `suspended` or `interrupted`, or on a media element `pause`/`error` you did not cause:
1. stop the queue;
2. show "Audio output changed. Tap to resume coaching.";
3. call `unlockAudio()` again on the next gesture.

```ts
export function watchAudioInterruptions(ctx: AudioContext | null, onInterrupt: (r: 'devicechange' | 'context-suspended' | 'context-interrupted') => void): () => void {
  const onDevice = (): void => onInterrupt('devicechange');
  const onState = (): void => {
    if (ctx?.state === 'interrupted') onInterrupt('context-interrupted');
    else if (ctx?.state === 'suspended') onInterrupt('context-suspended');
  };
  navigator.mediaDevices?.addEventListener('devicechange', onDevice);
  ctx?.addEventListener('statechange', onState);
  return () => { navigator.mediaDevices?.removeEventListener('devicechange', onDevice); ctx?.removeEventListener('statechange', onState); };
}
```

## 6. Page Lifecycle (browser interruptions)

From Chrome's Page Lifecycle doc and BCD:
- States: active → passive (blur) → hidden (`visibilitychange`) → frozen (`freeze`) → back via `resume`; terminated (`pagehide`); discarded (no event, check `document.wasDiscarded` on the next load).
- **`freeze`, `resume` and `document.wasDiscarded` are Chromium-only (Chrome 68+).** All three are present in Chrome 158 (probe). `visibilitychange` is universal (Chrome 62, Firefox 56, Safari 14.1).
- Treat **`visibilitychange` → hidden as possibly the last event you get**. On mobile, `pagehide`/`unload` often never fire. In MoveGuard: interrupt the assessment, freeze recording, checkpoint, and stop speech.
- `pagehide` with `persisted === true` means the page is entering the back/forward cache; `pageshow.persisted === true` means it was restored. On restore, re-acquire the camera and re-validate.
- **Never use `unload`.** It is deprecated and blocks the bfcache. Add `beforeunload` only while a recording is unsaved, and remove it afterwards.
- In `freeze`: persist state, then close connections and timers. IndexedDB writes started in `visibilitychange`/`freeze` can complete, but don't rely on `onsuccess` running.
- TS 7's `DocumentEventMap` has `visibilitychange` but not `freeze`/`resume`. `addEventListener('freeze', …)` still compiles through the string overload.

```ts
export function watchPageLifecycle(h: { onHidden(): void; onVisible(): void; onFreeze?(): void; onResume?(): void;
    onPageHide?(persisted: boolean): void; onPageShow?(persisted: boolean): void }): () => void {
  const onVisibility = (): void => (document.visibilityState === 'hidden' ? h.onHidden() : h.onVisible());
  const onFreeze = (): void => h.onFreeze?.();
  const onResume = (): void => h.onResume?.();
  const onPageHide = (e: PageTransitionEvent): void => h.onPageHide?.(e.persisted);
  const onPageShow = (e: PageTransitionEvent): void => h.onPageShow?.(e.persisted);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', onResume);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility); document.removeEventListener('freeze', onFreeze);
    document.removeEventListener('resume', onResume); window.removeEventListener('pagehide', onPageHide); window.removeEventListener('pageshow', onPageShow);
  };
}
```

## 7. Camera track events (`MediaStreamTrack`)

- **`ended`** fires when the source stops for reasons outside the page: device unplugged, permission revoked, hardware or OS failure.
  - **Verified: our own `track.stop()` sets `readyState = 'ended'` but does NOT fire `ended`**, so update your state machine yourself when you stop.
- **`mute` / `unmute`** fire when the track temporarily cannot deliver frames (`track.muted`), e.g. the OS or another app took the camera, or an incoming call on mobile. Treat `mute` as an interruption, and `unmute` as "may resume after re-validation".
- `devicechange` does not say what changed. Re-enumerate and check that the active camera's `deviceId` is still listed:

```ts
export async function isCameraStillPresent(track: MediaStreamTrack): Promise<boolean> {
  const id = track.getSettings().deviceId;
  if (!id) return track.readyState === 'live';
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.some((d) => d.kind === 'videoinput' && d.deviceId === id);
}
```
- Observed `getSettings()` for Chrome's fake camera with `{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}}`: `width 1280`, `height 720`, `frameRate 20`, `aspectRatio 1.777…`, `deviceId`, `groupId`, `resizeMode 'none'`.
  - `ideal` constraints are not guarantees, so read the settings back and show the real fps.

## 8. Battery, Low Power Mode, CPU pressure

- **Battery Status API**: `navigator.getBattery(): Promise<BatteryManager>`.
  - Fields: `charging`, `chargingTime`, `dischargingTime`, `level` (0–1). Events: `chargingchange`, `levelchange`, `chargingtimechange`, `dischargingtimechange`.
  - **Chromium only** (Chrome 38+, including Android, and Edge). **Firefox removed it in v52. Safari never shipped it.**
  - Secure contexts only and not in workers. Missing from TS 7 lib.dom; see the ambient file. The headless probe reported `level 1, charging true`.
  - Low-battery rule from the brief: `!charging && level < 0.15`.
- **Low Power Mode is not exposed by any browser API.**
  - WebKit intentionally caps `requestAnimationFrame` at 30 fps in iOS Low Power Mode (WebKit bug 215745), along with some CSS and WAAPI animations.
  - Other throttling (e.g. cross-origin iframes) looks the same. The only portable signal is a **sustained low achieved frame rate**. Say "your device may be saving power" and never claim to detect Low Power Mode.
- **Compute Pressure API**: `new PressureObserver(cb)`, then `observe('cpu', { sampleInterval })`. States are `nominal|fair|serious|critical`.
  - Chrome 125+ **desktop only** (not Android, Firefox, or Safari). `PressureObserver.knownSources` was `['cpu']` in the probe.
  - Gated by the Permissions-Policy `compute-pressure`. It is an optional extra hint.
- Device hints for model choice: `navigator.hardwareConcurrency` (universal) and `navigator.deviceMemory` (Chromium, coarse GiB; missing from TS 7 lib.dom).

```ts
export async function watchLowBattery(onChange: (low: boolean) => void): Promise<(() => void) | null> {
  if (typeof navigator.getBattery !== 'function') return null;           // Safari/Firefox
  const battery = await navigator.getBattery();
  const check = (): void => onChange(!battery.charging && battery.level < 0.15);
  battery.addEventListener('levelchange', check); battery.addEventListener('chargingchange', check); check();
  return () => { battery.removeEventListener('levelchange', check); battery.removeEventListener('chargingchange', check); };
}
export function createFpsMeter(windowMs = 5000): { tick(nowMs: number): number } {    // feed rVFC timestamps
  const stamps: number[] = [];
  return { tick(nowMs) {
    stamps.push(nowMs);
    while (stamps.length > 0 && nowMs - stamps[0] > windowMs) stamps.shift();
    const span = stamps.length > 1 ? nowMs - stamps[0] : 0;
    return span > 0 ? ((stamps.length - 1) * 1000) / span : 0;
  } };
}
```

## 9. Ambient declarations to copy (TypeScript 7.0 lacks these)

The file is `.agent-builds/research-platform/examples/src/platform-globals.d.ts` (type-checked). It declares:
- `SpeechRecognition` (+ `processLocally`, `available`, `install`), with `Window.SpeechRecognition` and `Window.webkitSpeechRecognition` optional;
- `SpeechRecognitionAvailabilityStatus` and `SpeechRecognitionOptions`;
- `Navigator.getBattery?` and `BatteryManager`, plus `Navigator.deviceMemory?`;
- `AudioContext.setSinkId?` and `AudioContext.sinkId?`;
- `PressureObserver` (optional global), `PressureRecord`, and `PressureState`.

Put it in `apps/app/src/types/platform-globals.d.ts`, which is covered by `"include": ["src"]`. Feature-detect every member at runtime.

## 10. Unverified or open items
- Live ElevenLabs and Gemini calls. There are no keys here; every request and response shape above was replayed through mock transports or taken from the docs. Gemini model availability changes often, so re-check the models page before release.
- Speech recognition with a real microphone, on-device pack installation, and Safari/Firefox behaviour.
- The AudioContext suspended-before-gesture state (documented policy; not reproduced headless), and `sinkchange` behaviour when the *system default* device changes.
- Mobile-specific interruption behaviour (calls, Bluetooth disconnects on iOS/Android). Plan for it; it cannot be tested in headless Chrome.
