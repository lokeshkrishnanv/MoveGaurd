# MediaPipe Pose Landmarker: reference for MoveGuard

Installed: `@mediapipe/tasks-vision@1.4.0` (single type file `node_modules/@mediapipe/tasks-vision/vision.d.ts`).
Self-hosted assets: `/mediapipe/wasm/*` (copied by `scripts/copy-mediapipe.mjs`), `/models/pose_landmarker_lite.task` (5,777,746 bytes), `/models/pose_landmarker_full.task` (9,398,198 bytes).

**How this was verified (2026-12-14):** names and signatures from `vision.d.ts`; behaviour from reading `vision_bundle.mjs` and from runtime tests in headless Chrome 158 (Windows, SwiftShader WebGL) with a real photo of a person:
- `.agent-builds/research-platform/scripts/mp-verify.mjs`: options, errors, timestamps, CSP, workers, telemetry. Results are in `out/mp-verify.json`.
- `.agent-builds/research-platform/examples/src/pose-engine.ts`, `pose.worker.ts`, `pose-worker-client.ts`: the code in this document. It type-checks with the repo's tsconfig and runs in a real Vite 8 build (production and dev) under the planned strict CSP. The harness (`harness.ts`, run with `scripts/harness-run.mjs`) got 15/15 main-thread frames and 10/10 worker frames, each with 33 landmarks.
- Items marked **(unverified)** were not exercised here.

---

## 1. Rules (read these first)

1. Use `runningMode: 'VIDEO'` and `detectForVideo(frame, timestampMs)`. Web has no `LIVE_STREAM` mode (`RunningMode = "IMAGE" | "VIDEO"`).
2. **Timestamps must strictly increase.** A repeated or decreasing timestamp throws, and it also **permanently breaks that instance** (§7). Use `ts = Math.max(performance.now(), lastTs + 1)`.
3. **Never pass a video that has no frame yet** (`readyState < 2` or `videoWidth === 0`). That also breaks the instance permanently (§7).
4. WebGL is required even with `delegate: 'CPU'`, because every input frame is uploaded as a WebGL texture. Try GPU first and fall back to CPU. In SwiftShader or software GL, choose CPU (§5).
5. CSP needs `script-src 'self' 'wasm-unsafe-eval'`. Serve `.wasm` as `application/wasm` (§3).
6. **MediaPipe sends usage telemetry to Google** (`https://odml.pa.googleapis.com/v1/log`). Keep it blocked: `connect-src` must not allow that host, and optionally install the in-realm shim (§2).
7. Use one landmarker per page. Each `createFromOptions` instantiates its own WASM module. Call `close()` on unmount and never touch an instance after `close()`, which causes a WASM `Aborted()` (§9).
8. In a Vite worker, always pass `FilesetResolver.forVisionTasks(path, true)` (module loader). The Vite dev server needs a one-line middleware fix (§10).

## 2. Network behaviour and privacy

Requests observed with local paths (`forVisionTasks('/mediapipe/wasm')` plus a local model):

| Request | Who makes it | When |
|---|---|---|
| `/mediapipe/wasm/vision_wasm_internal.js` (or `…_module_internal.js`) | injected `<script crossorigin="anonymous">` appended to `document.body` (main thread); `importScripts` (classic worker); `import()` (module worker) | every `createFromOptions` |
| `/mediapipe/wasm/vision_wasm_internal.wasm` | `WebAssembly.instantiateStreaming` (falls back to an ArrayBuffer) | every `createFromOptions` |
| model `.task` | `fetch(modelAssetPath)`, only when you use `modelAssetPath` | create / `setOptions` with a new path |
| **`POST https://odml.pa.googleapis.com/v1/log`** | built-in metrics logger | queued at graph start, while running (latency stats), and at `close()`. Flushed every 60 s and on `close()` |

- **No CDN or model downloads happen** when you give local paths. The README's examples use jsDelivr; ignore them.
- Telemetry facts (verified at runtime, with every external host blocked):
  - Each request is a `Content-Type: application/x-protobuf` body of 136–361 bytes, with an `x-goog-api-key` header (a 39-character key embedded in the WASM).
  - The package README ("Privacy Notice") says the metrics cover performance and utilization, and that *"You are responsible for obtaining informed consent from your app users"*.
  - From the bundle: the payload includes OS family (from the UA), SDK version `1.4.0`, task (`PoseLandmarker`), running mode, init and inference latency stats, and CPU/GPU counts. At that size it cannot carry frames or landmarks.
  - There is **no opt-out option**. After the first failed send, the logger stops itself.
- **Blocking options** (both verified):
  1. **CSP** `connect-src 'self' …` without that host. The send is blocked, but Chrome logs two console errors per flush: `Connecting to 'https://odml.pa.googleapis.com/v1/log' violates … "connect-src 'self'"` and `Fetch API cannot load …`.
  2. **In-realm fetch shim** (`blockMediaPipeTelemetry()` below). It answers the logger locally with a 403 before the request is made. Nothing leaves the page, no CSP noise is logged, and the logger shuts down. Install it in the same realm (page or worker) **before** creating the landmarker.
  - The **Vite dev server sends no CSP**, so without the shim the telemetry *does* go out in development (observed: three POSTs per harness run).

```ts
// pose-engine.ts (verified)
const MEDIAPIPE_TELEMETRY_PREFIX = 'https://odml.pa.googleapis.com/';
export function blockMediaPipeTelemetry(): void {
  const scope = globalThis as typeof globalThis & { __mgMediapipeTelemetryBlocked?: true };
  if (scope.__mgMediapipeTelemetryBlocked) return;
  const originalFetch = scope.fetch.bind(scope);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(MEDIAPIPE_TELEMETRY_PREFIX)) return Promise.resolve(new Response(null, { status: 403 }));
    return originalFetch(input, init);
  };
  scope.__mgMediapipeTelemetryBlocked = true;
}
```
This relies on an undocumented URL. If a future version changes it, the CSP still blocks the request. The privacy page should say that MoveGuard blocks the library's usage metrics.

## 3. CSP, MIME types, files

| Need | Value | Evidence |
|---|---|---|
| WASM compile | `script-src 'self' 'wasm-unsafe-eval'` | Without it: `Aborted(CompileError: WebAssembly.instantiate(): Compiling or instantiating WebAssembly module violates … 'unsafe-eval' is not an allowed source …)` |
| Loader script | same-origin, covered by `script-src 'self'` | `<script>` injection (main thread) |
| Workers | `worker-src 'self'`. MediaPipe never creates blob: workers (`blob:` is only needed for Vite `?worker&inline`) | Strict-CSP worker run passed |
| Model and wasm fetch | `connect-src 'self'` | Passed |
| No `unsafe-eval` | The loader contains no `eval` or `new Function` | grep of `vision_wasm_internal.js` |

- Worker scripts get their own CSP from **their** response headers (same-origin URL workers), so serve worker JS with the same header. Nginx's per-location headers do this.
- `.wasm` served with the wrong MIME type still works, but logs `[error] wasm streaming compile failed: TypeError: … Incorrect response MIME type. Expected 'application/wasm'.` and `falling back to ArrayBuffer instantiation`. Vite dev/preview send the right type; nginx must map `wasm application/wasm`.
- `document.body` must exist before the first main-thread `createFromOptions`, because the loader `<script>` is appended to it.
- There are two loader flavours in `wasm/`. `vision_wasm_internal.*` is a classic script that sets `var ModuleFactory`. `vision_wasm_module_internal.*` is an ES module that sets `globalThis.ModuleFactory` and has `export default`.

## 4. API surface (exact, from `vision.d.ts`)

```ts
class FilesetResolver {
  static forVisionTasks(basePath?: string, useModule?: boolean): Promise<WasmFileset>;
}
// Verified return values (synchronous string join, no network, no SIMD probing):
// forVisionTasks('/mediapipe/wasm')       → { wasmLoaderPath: '/mediapipe/wasm/vision_wasm_internal.js', wasmBinaryPath: '/mediapipe/wasm/vision_wasm_internal.wasm' }
// forVisionTasks('/mediapipe/wasm', true) → { …/vision_wasm_module_internal.js, …/vision_wasm_module_internal.wasm }
// forVisionTasks()                         → '/vision_wasm_internal.js' (site root). A trailing slash gives '//' — omit it.
interface WasmFileset { wasmLoaderPath: string; wasmBinaryPath: string; assetLoaderPath?: string; assetBinaryPath?: string;
  crossOriginStorage?: CrossOriginStorageScope | false; } // experimental, default off — leave unset

class PoseLandmarker extends VisionTaskRunner {
  static POSE_CONNECTIONS: Connection[];            // 35 {start, end} pairs
  static createFromOptions(wasmFileset: WasmFileset, poseLandmarkerOptions: PoseLandmarkerOptions): Promise<PoseLandmarker>;
  static createFromModelBuffer(wasmFileset: WasmFileset, modelAssetBuffer: Uint8Array | ReadableStreamDefaultReader): Promise<PoseLandmarker>;
  static createFromModelPath(wasmFileset: WasmFileset, modelAssetPath: string): Promise<PoseLandmarker>;
  // ↑ the two shortcuts create IMAGE-mode tasks (no runningMode) — use createFromOptions.
  setOptions(options: PoseLandmarkerOptions): Promise<void>;
  detect(image: ImageSource): PoseLandmarkerResult;                         // IMAGE mode only (+ 3 overloads)
  detectForVideo(videoFrame: ImageSource, timestamp: number): PoseLandmarkerResult;
  detectForVideo(videoFrame: ImageSource, timestamp: number, imageProcessingOptions: ImageProcessingOptions): PoseLandmarkerResult;
  detectForVideo(videoFrame: ImageSource, timestamp: number, callback: PoseLandmarkerCallback): void;
  detectForVideo(videoFrame: ImageSource, timestamp: number, imageProcessingOptions: ImageProcessingOptions, callback: PoseLandmarkerCallback): void;
  close(): void;
}
type ImageSource = TexImageSource; // HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | ImageBitmap | ImageData | OffscreenCanvas | VideoFrame
```

Options (`PoseLandmarkerOptions extends VisionTaskOptions`). Defaults come from the d.ts and the bundle constructor.

| Option | Type | Default | Notes |
|---|---|---|---|
| `baseOptions.modelAssetPath` | `string` | — | fetched with `fetch`, so there is no progress events |
| `baseOptions.modelAssetBuffer` | `Uint8Array \| ReadableStreamDefaultReader` | — | Setting both path and buffer → `Cannot set both baseOptions.modelAssetPath and baseOptions.modelAssetBuffer`. Setting neither → `Either baseOptions.modelAssetPath or baseOptions.modelAssetBuffer must be set`. A 404 → `Failed to fetch model: /models/x.task (404)` |
| `baseOptions.delegate` | `'CPU' \| 'GPU'` | CPU | |
| `runningMode` | `'IMAGE' \| 'VIDEO'` | `'IMAGE'` | |
| `numPoses` | number | 1 | |
| `minPoseDetectionConfidence` | 0..1 | 0.5 | |
| `minPosePresenceConfidence` | 0..1 | 0.5 | |
| `minTrackingConfidence` | 0..1 | 0.5 | |
| `outputSegmentationMasks` | boolean | false | adds cost; leave off |
| `canvas` | `HTMLCanvasElement \| OffscreenCanvas` | an internal `OffscreenCanvas(1,1)` | cannot be changed later: `You must create a new task to reset the canvas.` |

`ImageProcessingOptions`:
- `rotationDegrees` must be a multiple of 90. Otherwise it throws `Expected rotation to be a multiple of 90°.`, which is non-fatal.
- **`regionOfInterest` is not supported by PoseLandmarker.** It throws `This task doesn't support region-of-interest.`, which is non-fatal.

Calling `detect()` on a VIDEO task throws `Task is not initialized with image mode. 'runningMode' must be set to 'IMAGE'.`, which is non-fatal.

## 5. Loading: model with progress, GPU→CPU fallback

```ts
// pose-engine.ts (verified)
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark, NormalizedLandmark, PoseLandmarkerOptions, PoseLandmarkerResult } from '@mediapipe/tasks-vision';

export const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm';
export const POSE_MODELS = { full: '/models/pose_landmarker_full.task', lite: '/models/pose_landmarker_lite.task' } as const;
export type Delegate = 'GPU' | 'CPU';
export interface ModelProgress { loaded: number; total: number | null; fromCache: boolean }
const MODEL_CACHE = 'mg-pose-models-v1';

export async function fetchModelWithProgress(url: string, onProgress: (p: ModelProgress) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const cache = typeof caches === 'undefined' ? null : await caches.open(MODEL_CACHE).catch(() => null);
  const cached = cache ? await cache.match(url) : undefined;
  const response = cached ?? (await fetch(url, { signal }));
  if (!response.ok || !response.body) throw new Error(`Model request failed (HTTP ${response.status})`);
  const header = Number(response.headers.get('Content-Length'));
  const total = Number.isFinite(header) && header > 0 ? header : null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    // gzip responses report the compressed length: never show > 100 %
    onProgress({ loaded, total: total !== null && loaded <= total ? total : null, fromCache: cached !== undefined });
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  if (!cached && cache) {
    const headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(loaded) };
    await cache.put(url, new Response(bytes.slice(), { headers })).catch(() => undefined);
  }
  return bytes;
}

const VIDEO_OPTIONS: PoseLandmarkerOptions = {
  runningMode: 'VIDEO', numPoses: 1,
  minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  outputSegmentationMasks: false,
};

export async function createPoseLandmarker(model: Uint8Array, preferGpu: boolean):
    Promise<{ landmarker: PoseLandmarker; delegate: Delegate; gpuError?: string }> {
  const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
  let gpuError: string | undefined;
  if (preferGpu) {
    try {
      const landmarker = await PoseLandmarker.createFromOptions(fileset, { ...VIDEO_OPTIONS, baseOptions: { modelAssetBuffer: model, delegate: 'GPU' } });
      return { landmarker, delegate: 'GPU' };
    } catch (err) { gpuError = err instanceof Error ? err.message : String(err); }
  }
  const landmarker = await PoseLandmarker.createFromOptions(fileset, { ...VIDEO_OPTIONS, baseOptions: { modelAssetBuffer: model, delegate: 'CPU' } });
  return { landmarker, delegate: 'CPU', gpuError };
}

/** Software WebGL (SwiftShader/llvmpipe): prefer CPU there. */
export function isSoftwareRenderer(): boolean {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch { return true; }
}
```
Verified facts behind this code:
- The progress callback fires with real byte counts (6 to 13 chunks for the 5.78 MB lite model). A second call returned identical bytes through the Cache API path.
- The **same `Uint8Array` can be reused** for the CPU retry after a GPU attempt.
- The masked `gl.RENDERER` is `"WebKit WebGL"`. The unmasked renderer under headless Chrome is `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`.
- GPU on SwiftShader is slow: first detect 2.5 s, steady 192 ms, versus CPU at 202 ms first and 36 ms steady on the same image.
- If WebGL is entirely unavailable, creation or the first frame fails with `Failed to obtain WebGL context from the provided canvas…` or `Unable to obtain required WebGL resource…` (strings from the bundle; **unverified** at runtime). Show the "browser not supported" state.
- Model choice per the capture brief: use `lite` when `navigator.hardwareConcurrency <= 4` or `navigator.deviceMemory <= 4` (`deviceMemory` is Chromium-only and missing from TS 7's lib.dom; see `platform-globals.d.ts`), or when the user chooses it.

## 6. Detection loop (main thread)

The official web guide pairs VIDEO mode with the render loop. Prefer `requestVideoFrameCallback`, which fires once per presented frame (Chrome 83, Safari 15.4, Firefox 132), and fall back to rAF with a `currentTime` check.

```ts
// pose-engine.ts (verified: 15/15 frames with a person, strictly increasing timestamps)
export interface DetectionLoop { stop(): void }
export function startDetectionLoop(video: HTMLVideoElement, landmarker: PoseLandmarker,
    onResult: (result: PoseLandmarkerResult, timestampMs: number) => void, onError: (err: unknown) => void): DetectionLoop {
  let stopped = false, lastTs = -Infinity, lastMediaTime = -1, handle = 0;
  const hasRvfc = typeof video.requestVideoFrameCallback === 'function';
  const schedule = (): void => { handle = hasRvfc ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick); };
  const tick = (): void => {
    if (stopped) return;
    const ready = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
    const newFrame = hasRvfc || video.currentTime !== lastMediaTime;
    if (ready && newFrame && document.visibilityState === 'visible') {
      lastMediaTime = video.currentTime;
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      let result: PoseLandmarkerResult;
      try { result = landmarker.detectForVideo(video, ts); }
      catch (err) { stopped = true; onError(err); return; } // instance is now unusable: close() + recreate
      onResult(result, ts);
    }
    schedule();
  };
  schedule();
  return { stop() { stopped = true; if (hasRvfc) video.cancelVideoFrameCallback(handle); else cancelAnimationFrame(handle); } };
}
```
- `requestVideoFrameCallback` metadata observed with Chrome's fake camera includes `captureTime`, `expectedDisplayTime`, `height`, `mediaTime`, `presentationTime`, `presentedFrames`, `width`, and the callback `now`. `performance.now()` at call time is the simplest strictly increasing clock, and it lines up with `PoseFrame.t` (subtract the session start).
- rVFC callbacks do not run while the page is hidden. Still stop the loop on `visibilitychange` (see ai-voice-apis.md §6) so that no frame is processed for the interrupted interval.
- Chrome's fake camera shows a synthetic pattern, so you get `landmarks: []` every frame (verified). Real-person tracking needs a real video.

## 7. Timestamp rules and the "poisoned graph" (verified)

- The unit is milliseconds, converted internally to **integer microseconds** (`ts × 1000`). The error for ts=5 then ts=5.0004 reads `Current minimum expected timestamp is 5002 but received 5001`. Fractional ms are fine as long as each step adds at least 1 µs.
- A repeated or decreasing timestamp throws:
  `INVALID_ARGUMENT: CalculatorGraph::Run() failed: Packet timestamp mismatch on a calculator receiving from stream "norm_rect". Current minimum expected timestamp is 100001 but received 100000. …`
  **Every later call** then throws `Encountered multiple errors: INVALID_ARGUMENT: Graph has errors: …`, even with good timestamps.
- A not-ready video (`document.createElement('video')` with no source, readyState 0) causes the same kind of permanent failure: `INTERNAL: … ROI width and height must be > 0` (plus a WebGL warning `texImage2D: no video`).
- Recovery that works:
  - **`close()` the broken instance (allowed) and create a new one.** This is the recommended path.
  - Undocumented alternative: `await setOptions({})` rebuilds the graph. The first call re-throws the old error, but the instance works afterwards.
- `setOptions(...)` always rebuilds the graph (about 15 ms) and **resets timestamps**. You may restart from small values after it.

## 8. Result shape (verified)

```ts
class PoseLandmarkerResult {
  readonly landmarks: NormalizedLandmark[][];      // [pose][33]; x,y ∈ [0,1] of the INPUT frame (raw, not mirrored)
  readonly worldLandmarks: Landmark[][];           // [pose][33]; metres
  readonly segmentationMasks?: MPMask[];           // only when outputSegmentationMasks: true
  close(): void;                                   // frees masks
}
interface NormalizedLandmark { x: number; y: number; z: number; visibility: number; presence?: number }
interface Landmark            { x: number; y: number; z: number; visibility: number; presence?: number }
```
- Pose models **do output `presence`**. Observed keys: `x, y, z, visibility, presence`. If the model lacks a field, `visibility` defaults to 0 and `presence` is omitted.
- No person: `landmarks: []`, `worldLandmarks: []`, `segmentationMasks: undefined`. This is not `null`.
- World landmarks:
  - The origin is the hip midpoint (measured `(-0.0002, -0.0001, 0.0004)`).
  - **+y is down**: the nose y was −0.55 m.
  - The `visibility` and `presence` values equal the image landmarks'.
- For a person facing the camera, the person's left hip has the **larger image x** (0.449 vs 0.358). That matches `packages/core` conventions.
- Indices 0–32 follow `packages/core/src/pose/landmarks.ts` (`LANDMARK`). `PoseLandmarker.POSE_CONNECTIONS` has 35 pairs (e.g. `{start:0,end:1}`).
- Each call returns **fresh objects**, so they are safe to store.
- The API expects exactly 33×4 numbers per frame, so drop `presence`:

```ts
export interface CoreLandmark { x: number; y: number; z: number; visibility: number }
export function toCoreLandmarks(points: ReadonlyArray<NormalizedLandmark | Landmark> | undefined): CoreLandmark[] | null {
  if (!points || points.length !== 33) return null;
  return points.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility }));
}
```
- Masks (if ever used) have the input size (960×640 in the test). They are backed by a `Float32Array` on CPU and a `WebGLTexture` on GPU. With the callback form, masks are valid only inside the callback. The returning form copies them. Call `result.close()` when done.
- The callback form returns `undefined` and calls the callback synchronously.

## 9. `setOptions`, `close`, lifecycle

- `setOptions(partial)` changes only the given keys, and passing `undefined` resets a key to its default. It returns a Promise: await it before the next `detectForVideo`.
- `close()` is idempotent (a double close raised no error).
  - **Use after close aborts the WASM runtime** (`Aborted(). Build with -sASSERTIONS for more info.`). Null your reference.
  - `close()` also flushes telemetry (§2).
- Two landmarkers can coexist (lite VIDEO plus full IMAGE worked), but each one compiles its own copy of the 14.8 MB WASM binary and allocates its own heap. Keep one.
- React 19 StrictMode mounts effects twice. Create the landmarker in an effect with a cancellation flag and `close()` in cleanup. Never share one instance between two mounted loops.

## 10. Running in a worker (verified matrix)

| Worker type | `useModule` | Result |
|---|---|---|
| classic (`new Worker(url)`) | `false` (default) | works (`importScripts`) |
| module (`{ type: 'module' }`) | `true` | works (`import()` of the ES loader) |
| module | `false` | fails: `ModuleFactory not set.` |
| classic | `true` | fails (the ES loader contains `export`). Inferred from code, **unverified** |

- **Vite keeps `{ type: 'module' }`** in production. The built code contains `new Worker(new URL('/assets/pose.worker-….js', ''+import.meta.url), {type:'module'})`, while the worker bundle itself is IIFE (`worker.format` default `'iife'`). The worker is therefore a module worker in dev **and** in build, so always pass `useModule: true`.
- **Vite dev-server bug:** Vite rewrites MediaPipe's runtime `import(url)` to `…/vision_wasm_module_internal.js?import`, then refuses to serve a `/public` JS file with `?import`. The error is `Failed to fetch dynamically imported module: …vision_wasm_module_internal.js?import`. Production builds are unaffected.
  - Verified fix: add this dev-only plugin to `apps/app/vite.config.ts`. That is a change in a file owned by the app-foundation brief, so request it.
  - Alternatively, run MediaPipe on the main thread, which works in dev and prod without changes.

```ts
// vite.config.ts → plugins: [react(), mediapipeWasmDevFix]
const mediapipeWasmDevFix = {
  name: 'mediapipe-wasm-dev-fix',
  apply: 'serve' as const,
  configureServer(server: import('vite').ViteDevServer) {
    server.middlewares.use((req, _res, next) => {
      if (req.url?.startsWith('/mediapipe/wasm/')) req.url = req.url.replace(/[?&]import(?=&|$)/, '').replace(/\?$/, '');
      next();
    });
  },
};
```
- Frames: in Chrome 158, `MediaStreamTrackProcessor` exists on `window` but **not** in dedicated workers, so don't rely on it. On each rVFC, create `new VideoFrame(video, { timestamp: µs })` (or `await createImageBitmap(video)`), **transfer** it, and `close()` it in the worker after detection. Keep at most one frame in flight and skip frames while the worker is busy.
- GPU delegate inside the worker works (it uses `OffscreenCanvas`).
- The app compiles with the DOM lib only. Type the worker global with a tiny interface instead of the WebWorker lib:

```ts
// pose.worker.ts (verified, abridged — full file in .agent-builds/research-platform/examples/src/)
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { blockMediaPipeTelemetry, toCoreLandmarks, type CoreLandmark } from './pose-engine';
export type PoseWorkerRequest =
  | { type: 'init'; wasmPath: string; model: ArrayBuffer }
  | { type: 'frame'; frame: VideoFrame | ImageBitmap; timestampMs: number }
  | { type: 'close' };
export type PoseWorkerResponse =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'result'; timestampMs: number; landmarks: CoreLandmark[] | null; world: CoreLandmark[] | null; inferenceMs: number }
  | { type: 'error'; stage: 'init' | 'frame'; message: string };
interface WorkerScope { onmessage: ((ev: MessageEvent<PoseWorkerRequest>) => void) | null; postMessage(m: PoseWorkerResponse): void }
const scope = self as unknown as WorkerScope;
let landmarker: PoseLandmarker | null = null;
let lastTs = -Infinity;
scope.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    void (async () => {
      blockMediaPipeTelemetry();                                             // same shim, worker realm
      const fileset = await FilesetResolver.forVisionTasks(msg.wasmPath, true); // module loader!
      landmarker = await PoseLandmarker.createFromOptions(fileset, {
        runningMode: 'VIDEO', numPoses: 1, baseOptions: { modelAssetBuffer: new Uint8Array(msg.model), delegate: 'CPU' } });
      scope.postMessage({ type: 'ready', delegate: 'CPU' });
    })().catch((e: unknown) => scope.postMessage({ type: 'error', stage: 'init', message: String(e) }));
  } else if (msg.type === 'frame') {
    try {
      if (!landmarker) throw new Error('Pose worker is not initialised');
      const ts = Math.max(msg.timestampMs, lastTs + 1); lastTs = ts;
      const t0 = performance.now();
      const r = landmarker.detectForVideo(msg.frame, ts);
      scope.postMessage({ type: 'result', timestampMs: ts, landmarks: toCoreLandmarks(r.landmarks[0]),
        world: toCoreLandmarks(r.worldLandmarks[0]), inferenceMs: performance.now() - t0 });
    } catch (e) { scope.postMessage({ type: 'error', stage: 'frame', message: String(e) }); }
    finally { msg.frame.close(); }
  } else { landmarker?.close(); landmarker = null; }
};
// main thread: new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
// per rVFC: const frame = new VideoFrame(video, { timestamp: Math.round(ts * 1000) }); worker.postMessage({ type: 'frame', frame, timestampMs: ts }, [frame]);
```
The full worker (with GPU→CPU fallback) and the client with back-pressure are in `pose.worker.ts` and `pose-worker-client.ts` in the scratch folder. Both type-check and pass the runtime harness.

## 11. Performance notes

Measured in headless Chrome 158 with SwiftShader on a 16-thread desktop. These are indicative only; real GPUs and phones differ.

| Case | Create | First detect | Steady detect |
|---|---|---|---|
| full, CPU, main thread, 960×640 image | 350 ms | 202 ms | 36 ms (median) |
| full, GPU (SwiftShader), main thread | 254 ms | 2,566 ms | 192 ms |
| lite, CPU, module worker (ImageBitmap, then VideoFrame) | 229 ms | 191 ms | 28 ms (2nd frame) |
| lite from `modelAssetBuffer` | 226 ms | — | — |

- The models run at fixed input sizes (detector 224×224, landmarker 256×256, float16, per the official model table). A larger camera resolution only adds upload and conversion cost. 1280×720 is fine, and 640×480 is cheaper on weak phones.
- Never run detection while hidden or interrupted. Skip frames instead of queueing them. Leave masks off.
- Don't use IMAGE-mode `detect()` for video, because it resets tracking every call.
- Track fps and inference ms (the capture brief's low-power hint is < 12 fps for 5 s).

## 12. Console noise to expect (benign; whitelist it in smoke tests)

- `[error] INFO: Created TensorFlow Lite XNNPACK delegate for CPU.` This is logged at **error** level on every CPU init.
- `Graph successfully started running.`, `Graph finished closing successfully.`, `GL version: 3.0 (OpenGL ES 3.0 (WebGL 2.0 …))`, and `W… OpenGL error checking is disabled`.
- `W… Feedback manager requires a model with a single signature inference. Disabling support for feedback tensors.`
- `W… Using NORM_RECT without IMAGE_DIMENSIONS is only supported for the square ROI. …`
- `GL Driver Message (OpenGL, Performance, …): GPU stall due to ReadPixels`. This comes from the CPU delegate with video input.
- Vite dev only: `Failed to load source map for …/vision_bundle.mjs … vision_bundle_mjs.js.map`. The bundle's `sourceMappingURL` names a file that is not shipped.
- Under the production CSP without the shim: the two CSP violation lines from §2.

## 13. Unverified or out of scope

- Behaviour on real mobile GPUs, Safari, and Firefox. All runtime evidence here is Chromium plus SwiftShader.
- Accuracy and jitter on real people beyond one test photo and a canvas-captured video of it.
- The exact WebGL-unavailable failure path (messages taken from the bundle).
- `crossOriginStorage` (experimental) was not tested. Leave it off.
