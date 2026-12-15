/**
 * On-device pose engine: MediaPipe PoseLandmarker in VIDEO mode with self-hosted WASM and model
 * (docs/reference/mediapipe-pose.md). Emits RAW landmarks (never smoothed) for every presented video frame.
 *
 * Rules honoured here: strictly increasing timestamps per instance (a repeat poisons the graph), never detect on
 * a video without a frame, never while the page is hidden or the engine is paused, GPU first with CPU fallback
 * (CPU on software WebGL), one instance per page, close() on teardown and never touch an instance after it.
 */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PoseLandmarkerOptions, PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import type { Landmark } from '@moveguard/core';
import { MEDIAPIPE_WASM_PATH, POSE_MODELS } from '../../config';
import { isSoftwareRenderer, webAssemblySupported, webglSupported, type PoseModelVariant } from './device';
import { PoseLoadError, toPoseLoadError } from './errors';
import { fetchModelWithProgress, type ModelProgress } from './model';

export type PoseDelegate = 'GPU' | 'CPU';

export interface RawPoseResult {
  /** detector timestamp (performance.now() based, strictly increasing) */
  ts: number;
  landmarks: Landmark[] | null;
  world: Landmark[] | null;
}

export interface PoseEngineStats {
  /** detections per second over the last ~5 s */
  fps: number;
  /** median inference time of recent frames, ms */
  latencyMs: number;
  delegate: PoseDelegate | null;
  model: PoseModelVariant | null;
}

/**
 * The MediaPipe WebAssembly runtime prints its informational start-up line ("INFO: Created TensorFlow Lite XNNPACK
 * delegate for CPU.") through console.error, which reads as a failure in the console. Only that exact
 * informational line is dropped; every other message passes through unchanged.
 */
let mediapipeInfoFilterInstalled = false;
export function isMediapipeInfoLine(args: readonly unknown[]): boolean {
  return args.length === 1 && typeof args[0] === 'string' && /^INFO: Created TensorFlow Lite XNNPACK delegate for CPU\.?$/.test(args[0]);
}
function installMediapipeInfoFilter(): void {
  if (mediapipeInfoFilterInstalled || typeof console === 'undefined') return;
  mediapipeInfoFilterInstalled = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (!isMediapipeInfoLine(args)) original(...args);
  };
}

const VIDEO_OPTIONS: PoseLandmarkerOptions = {
  runningMode: 'VIDEO',
  numPoses: 1,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
  outputSegmentationMasks: false,
};

const TELEMETRY_PREFIX = 'https://odml.pa.googleapis.com/';

/** MediaPipe posts usage metrics to Google; answer them locally so nothing leaves the page (mediapipe-pose.md §2). */
export function blockMediaPipeTelemetry(): void {
  const scope = globalThis as typeof globalThis & { __mgMediapipeTelemetryBlocked?: true };
  if (scope.__mgMediapipeTelemetryBlocked || typeof scope.fetch !== 'function') return;
  const originalFetch = scope.fetch.bind(scope);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(TELEMETRY_PREFIX)) return Promise.resolve(new Response(null, { status: 403 }));
    return originalFetch(input, init);
  };
  scope.__mgMediapipeTelemetryBlocked = true;
}

/** 33 landmarks without the `presence` field, or null when no pose was found. */
export function toCoreLandmarks(points: ReadonlyArray<{ x: number; y: number; z: number; visibility?: number }> | undefined): Landmark[] | null {
  if (!points || points.length !== 33) return null;
  return points.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: typeof p.visibility === 'number' ? p.visibility : 0 }));
}

export class PoseEngine {
  private landmarker: PoseLandmarker | null = null;
  private modelBytes: Uint8Array | null = null;
  private variant: PoseModelVariant | null = null;
  private delegate: PoseDelegate | null = null;
  private lastTs = -Infinity;
  private loop: { stop(): void } | null = null;
  private stamps: number[] = [];
  private latencies: number[] = [];
  private closed = false;

  get ready(): boolean {
    return !!this.landmarker;
  }

  get model(): PoseModelVariant | null {
    return this.variant;
  }

  stats(): PoseEngineStats {
    const now = this.stamps.length ? this.stamps[this.stamps.length - 1]! : 0;
    const recent = this.stamps.filter((s) => now - s <= 5000);
    const span = recent.length > 1 ? recent[recent.length - 1]! - recent[0]! : 0;
    const sorted = [...this.latencies].sort((a, b) => a - b);
    return {
      fps: span > 0 ? ((recent.length - 1) * 1000) / span : 0,
      latencyMs: sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0,
      delegate: this.delegate,
      model: this.variant,
    };
  }

  /** Download (or reuse) the model and create the landmarker. Safe to call again to switch variants. */
  async load(variant: PoseModelVariant, onProgress: (p: ModelProgress) => void, signal?: AbortSignal): Promise<void> {
    this.closed = false;
    if (!webAssemblySupported()) throw new PoseLoadError('wasm_unsupported', 'WebAssembly is not available');
    if (!webglSupported()) throw new PoseLoadError('webgl_unsupported', 'WebGL is not available');
    if (this.landmarker && this.variant === variant) return;
    this.stopLoop();
    this.disposeLandmarker();
    blockMediaPipeTelemetry();
    let bytes: Uint8Array;
    try {
      bytes = this.variant === variant && this.modelBytes ? this.modelBytes : await fetchModelWithProgress(POSE_MODELS[variant], onProgress, signal);
    } catch (err) {
      throw toPoseLoadError(err, 'fetch');
    }
    if (signal?.aborted || this.closed) throw new DOMException('Aborted', 'AbortError');
    this.modelBytes = bytes;
    this.variant = variant;
    await this.createLandmarker(signal);
  }

  private async createLandmarker(signal?: AbortSignal): Promise<void> {
    const bytes = this.modelBytes;
    if (!bytes) throw new PoseLoadError('init', 'Model not loaded');
    let landmarker: PoseLandmarker;
    let delegate: PoseDelegate;
    installMediapipeInfoFilter();
    try {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
      const preferGpu = !isSoftwareRenderer();
      try {
        if (!preferGpu) throw new Error('software renderer');
        landmarker = await PoseLandmarker.createFromOptions(fileset, { ...VIDEO_OPTIONS, baseOptions: { modelAssetBuffer: bytes, delegate: 'GPU' } });
        delegate = 'GPU';
      } catch {
        landmarker = await PoseLandmarker.createFromOptions(fileset, { ...VIDEO_OPTIONS, baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' } });
        delegate = 'CPU';
      }
    } catch (err) {
      throw toPoseLoadError(err, 'init');
    }
    if (signal?.aborted || this.closed) {
      landmarker.close();
      throw new DOMException('Aborted', 'AbortError');
    }
    this.landmarker = landmarker;
    this.delegate = delegate;
    this.lastTs = -Infinity;
  }

  /**
   * Run detection once per presented video frame (requestVideoFrameCallback, rAF fallback). `onError` receives a
   * detection failure; the instance is then rebuilt from the in-memory model on the next start().
   */
  start(video: HTMLVideoElement, onResult: (r: RawPoseResult) => void, onError: (err: PoseLoadError) => void): void {
    this.stopLoop();
    const landmarker = this.landmarker;
    if (!landmarker) {
      onError(new PoseLoadError('init', 'The pose model is not loaded'));
      return;
    }
    let stopped = false;
    let handle = 0;
    let lastMediaTime = -1;
    const hasRvfc = typeof video.requestVideoFrameCallback === 'function';
    const schedule = (): void => {
      handle = hasRvfc ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    const tick = (): void => {
      if (stopped) return;
      const ready = video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
      const newFrame = hasRvfc || video.currentTime !== lastMediaTime;
      if (ready && newFrame && document.visibilityState === 'visible') {
        lastMediaTime = video.currentTime;
        const ts = Math.max(performance.now(), this.lastTs + 1);
        this.lastTs = ts;
        let result: PoseLandmarkerResult;
        const t0 = performance.now();
        try {
          result = landmarker.detectForVideo(video, ts);
        } catch (err) {
          // The graph is now unusable: close it and rebuild before the next start().
          stopped = true;
          this.loop = null;
          this.disposeLandmarker();
          void this.rebuildQuietly();
          onError(toPoseLoadError(err, 'detect'));
          return;
        }
        this.noteTiming(ts, performance.now() - t0);
        onResult({ ts, landmarks: toCoreLandmarks(result.landmarks[0]), world: toCoreLandmarks(result.worldLandmarks[0]) });
      }
      if (!stopped) schedule();
    };
    schedule();
    this.loop = {
      stop: () => {
        stopped = true;
        if (hasRvfc) video.cancelVideoFrameCallback(handle);
        else cancelAnimationFrame(handle);
      },
    };
  }

  private rebuildPromise: Promise<void> | null = null;

  private rebuildQuietly(): Promise<void> {
    this.rebuildPromise ??= this.createLandmarker()
      .catch(() => undefined)
      .finally(() => {
        this.rebuildPromise = null;
      });
    return this.rebuildPromise;
  }

  /** Wait for a pending rebuild after a detection failure (resolves immediately otherwise). */
  async whenReady(): Promise<boolean> {
    if (this.rebuildPromise) await this.rebuildPromise;
    if (!this.landmarker && this.modelBytes && !this.closed) await this.rebuildQuietly();
    return !!this.landmarker;
  }

  private noteTiming(ts: number, latency: number): void {
    this.stamps.push(ts);
    while (this.stamps.length > 0 && ts - this.stamps[0]! > 5000) this.stamps.shift();
    this.latencies.push(latency);
    if (this.latencies.length > 30) this.latencies.shift();
  }

  stopLoop(): void {
    this.loop?.stop();
    this.loop = null;
  }

  get running(): boolean {
    return !!this.loop;
  }

  private disposeLandmarker(): void {
    const lm = this.landmarker;
    this.landmarker = null;
    try {
      lm?.close();
    } catch {
      /* close is idempotent; ignore teardown errors */
    }
  }

  /** Release the WASM instance. The engine can be loaded again afterwards. */
  close(): void {
    this.closed = true;
    this.stopLoop();
    this.disposeLandmarker();
    this.stamps = [];
    this.latencies = [];
  }
}
