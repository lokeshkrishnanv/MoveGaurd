/**
 * Capture orchestrator (no JSX): owns the camera, the pose engine, the live pipeline, the recorder, checkpointing
 * and audio, and drives the pure state machine in machine.ts. React subscribes via subscribe()/getSnapshot().
 */
import {
  getProtocol,
  PROTOCOL_VERSION,
  type AssessmentProtocol,
  type AssessmentType,
  type InterruptionReason,
  type LiveTrackingState,
  type PoseFrame,
  type QualityReport,
  type SessionCheckpoint,
  type SessionStatus,
  type VideoGeometry,
} from '@moveguard/core';
import type { PoseCanvasHandle } from '@moveguard/ui';
import { CameraController } from '../../../services/camera/controller';
import { defaultFacing } from '../../../services/camera/constraints';
import { CameraError, mapCameraError } from '../../../services/camera/errors';
import { FrameStatsSampler, personBoxFromLandmarks } from '../../../services/camera/frameStats';
import { watchLowBattery, watchPageLifecycle } from '../../../services/camera/lifecycle';
import type { CameraDevice, CameraFacing, CameraInfo, CameraInterruptionReason } from '../../../services/camera/types';
import { newId } from '../../../services/data/ids';
import { preferredModel, storeModelPreference, type PoseModelVariant } from '../../../services/pose/device';
import { PoseEngine, type RawPoseResult } from '../../../services/pose/engine';
import { PoseLoadError, toPoseLoadError } from '../../../services/pose/errors';
import type { ModelProgress } from '../../../services/pose/model';
import { getSessionStore, type SessionStore } from '../../../services/session';
import { CaptureVoice, type SpokenCue } from './audio';
import { formCueFor, repCues, setupCueFor, SetupCueThrottle } from './cues';
import { captureReducer, hasUnsavedRecording, initialCaptureState, isLivePhase, type CaptureEvent, type CaptureState, type FinishReason } from './machine';
import { LivePipeline } from './pipeline';
import { SessionRecorder } from './recorder';

export const COUNTDOWN_MS = 3000;
export const CHECKPOINT_INTERVAL_MS = 2000;
/** Keep recording briefly after the last rep so the offline analysis sees its full ending. */
export const FINISH_TAIL_MS = 1500;
/** Running is time-based: 30 s target (protocol: 30 to 45 s), finishing once enough strikes were seen. */
export const RUNNING_TARGET_MS = 30_000;
const LOW_FPS = 12;
const LOW_FPS_SUSTAIN_MS = 5000;
const UI_EMIT_INTERVAL_MS = 120;
const VIDEO_READY_TIMEOUT_MS = 12_000;

export interface CaptureOptions {
  type: AssessmentType;
  painReported: boolean;
  /** resume this stored session (already validated as resumable by the page) */
  resume?: SessionCheckpoint;
  store?: SessionStore;
  onDone(clientSessionId: string): void;
}

export interface TrackingChip {
  status: LiveTrackingState['status'];
  confidence: number;
  lowerLimbConfidence: number;
}

export interface CaptureSnapshot {
  state: CaptureState;
  protocol: AssessmentProtocol;
  clientSessionId: string;
  camera: CameraInfo | null;
  devices: CameraDevice[];
  modelVariant: PoseModelVariant;
  modelProgress: ModelProgress | null;
  quality: QualityReport | null;
  tracking: TrackingChip | null;
  passingForMs: number;
  countdownRemainingMs: number | null;
  completedReps: number;
  requiredReps: number;
  recordingMs: number;
  maxDurationMs: number;
  /** running only: target recording time */
  targetMs: number | null;
  /** all reps recorded; a short tail is being captured before finishing */
  completing: boolean;
  lastCue: SpokenCue | null;
  lowBattery: { level: number } | null;
  lowFps: { fps: number } | null;
  /** the camera's picture shape differs from earlier segments: resuming would mix incompatible frames */
  geometryMismatch: boolean;
  audio: { available: boolean; muted: boolean; needsUnlock: boolean; error: string | null };
  saveWarning: string | null;
  /** detections per second and median inference time (diagnostics, low-power hints) */
  perf: { fps: number; latencyMs: number; delegate: string | null; frames: number };
}

type Listener = () => void;

export class CaptureController {
  readonly protocol: AssessmentProtocol;
  readonly clientSessionId: string;
  private state: CaptureState;
  private readonly store: SessionStore;
  private readonly camera = new CameraController();
  private readonly engine = new PoseEngine();
  private readonly sampler = new FrameStatsSampler();
  private readonly voice: CaptureVoice;
  private readonly setupCues = new SetupCueThrottle();
  private pipeline: LivePipeline | null = null;
  private recorder: SessionRecorder;
  private video: HTMLVideoElement | null = null;
  private overlay: PoseCanvasHandle | null = null;
  private listeners = new Set<Listener>();
  private snapshot: CaptureSnapshot;
  private cleanups: (() => void)[] = [];
  private mounted = false;
  private epoch = 0;
  private readonly pageT0 = performance.now();

  private cameraInfo: CameraInfo | null = null;
  private devices: CameraDevice[] = [];
  private facing: CameraFacing = defaultFacing();
  private deviceId: string | null = null;
  private modelVariant: PoseModelVariant = preferredModel();
  private modelProgress: ModelProgress | null = null;
  private quality: QualityReport | null = null;
  private tracking: TrackingChip | null = null;
  private passingForMs = 0;
  private countdownStartedAt: number | null = null;
  private recordingMs = 0;
  private lastRecordingPt: number | null = null;
  private tailUntilPt: number | null = null;
  private lowBattery: { level: number } | null = null;
  private lowFpsSince: number | null = null;
  private lowFps: { fps: number } | null = null;
  private geometryMismatch = false;
  private startedAt: string | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private lastWrittenKey = '';
  private checkpointTimer: ReturnType<typeof setInterval> | null = null;
  private fpsTimer: ReturnType<typeof setInterval> | null = null;
  private lastEmit = 0;
  private emitTimer: ReturnType<typeof setTimeout> | null = null;
  private saveWarning: string | null = null;
  private muted = false;
  /** the user left or discarded: no further checkpoints on teardown */
  private released = false;

  constructor(private readonly options: CaptureOptions) {
    this.protocol = getProtocol(options.type);
    this.store = options.store ?? getSessionStore();
    const resume = options.resume;
    this.clientSessionId = resume?.clientSessionId ?? newId();
    this.startedAt = resume?.startedAt ?? null;
    this.state = initialCaptureState(!!resume);
    this.voice = new CaptureVoice(this.protocol.liveCues);
    this.recorder = new SessionRecorder(
      {
        clientSessionId: this.clientSessionId,
        type: options.type,
        protocolVersion: PROTOCOL_VERSION,
        view: this.protocol.cameraSetup.view,
        startedAt: resume?.startedAt ?? new Date().toISOString(),
        video: resume?.session.video ?? { width: 1280, height: 720, mirrored: false },
        painReported: resume?.session.painReported ?? options.painReported,
      },
      resume?.session,
    );
    this.muted = this.voice.state()?.settings.muted ?? false;
    this.snapshot = this.buildSnapshot();
  }

  // ───────────────────────── React bridge ─────────────────────────

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): CaptureSnapshot => this.snapshot;

  private emit(immediate = false): void {
    const now = performance.now();
    if (!immediate && now - this.lastEmit < UI_EMIT_INTERVAL_MS) {
      this.emitTimer ??= setTimeout(() => {
        this.emitTimer = null;
        this.emit(true);
      }, UI_EMIT_INTERVAL_MS);
      return;
    }
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.lastEmit = now;
    this.snapshot = this.buildSnapshot();
    for (const l of [...this.listeners]) l();
  }

  private buildSnapshot(): CaptureSnapshot {
    const audioState = this.voice.state();
    const running = this.protocol.type === 'running';
    return {
      state: this.state,
      protocol: this.protocol,
      clientSessionId: this.clientSessionId,
      camera: this.cameraInfo,
      devices: this.devices,
      modelVariant: this.modelVariant,
      modelProgress: this.modelProgress,
      quality: this.quality,
      tracking: this.tracking,
      passingForMs: this.passingForMs,
      countdownRemainingMs:
        this.state.phase === 'countdown' && this.countdownStartedAt !== null
          ? Math.max(0, COUNTDOWN_MS - (performance.now() - this.countdownStartedAt))
          : null,
      completedReps: this.recorder.completedReps,
      requiredReps: this.protocol.requiredReps,
      recordingMs: this.recordingMs,
      maxDurationMs: this.protocol.maxDurationSec * 1000,
      targetMs: running ? RUNNING_TARGET_MS : null,
      completing: this.tailUntilPt !== null,
      lastCue: this.voice.lastCue,
      lowBattery: this.lowBattery,
      lowFps: this.lowFps,
      geometryMismatch: this.geometryMismatch,
      audio: {
        available: this.voice.available,
        muted: audioState?.settings.muted ?? this.muted,
        needsUnlock: audioState?.needsUnlock ?? false,
        error: audioState?.error ?? null,
      },
      saveWarning: this.saveWarning,
      perf: (() => {
        const st = this.engine.stats();
        return { fps: Math.round(st.fps), latencyMs: Math.round(st.latencyMs), delegate: st.delegate, frames: this.frameCount };
      })(),
    };
  }

  attachVideo = (el: HTMLVideoElement | null): void => {
    this.video = el;
    if (el) {
      el.muted = true;
      el.playsInline = true;
      const stream = this.camera.mediaStream;
      if (stream && el.srcObject !== stream) {
        el.srcObject = stream;
        void el.play().catch(() => undefined);
      }
    }
  };

  attachOverlay = (handle: PoseCanvasHandle | null): void => {
    this.overlay = handle;
  };

  // ───────────────────────── lifecycle ─────────────────────────

  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.cleanups.push(
      this.camera.onInterruption((reason: CameraInterruptionReason) => this.interrupt(reason)),
      watchPageLifecycle({
        onHidden: () => this.interrupt('visibility_hidden'),
        onVisible: () => this.emit(true),
        onFreeze: () => this.interrupt('page_hidden'),
        onPageHide: () => this.interrupt('page_hidden'),
        onPageShow: () => this.emit(true),
      }),
      this.voice.subscribe(() => this.emit()),
    );
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (hasUnsavedRecording(this.state)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    this.cleanups.push(() => window.removeEventListener('beforeunload', onBeforeUnload));
    void watchLowBattery((low, level) => {
      this.lowBattery = low ? { level } : null;
      this.emit();
    }).then((stop) => {
      if (!stop) return;
      if (this.mounted) this.cleanups.push(stop);
      else stop();
    });
  }

  /** Tear everything down. An in-progress recording is checkpointed as interrupted (recoverable). */
  unmount(): void {
    if (!this.mounted) return;
    if (hasUnsavedRecording(this.state) && !this.released) {
      this.recorder.endSegment(true);
      this.state = { ...this.state, phase: 'interrupted', interruption: 'page_hidden' };
      this.checkpoint('interrupted', 'page_hidden');
    }
    this.mounted = false;
    this.epoch++;
    for (const c of this.cleanups.splice(0)) c();
    this.stopTimers();
    this.engine.close();
    this.camera.stop();
    this.voice.stop();
    if (this.video) this.video.srcObject = null;
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.emitTimer = null;
  }

  // ───────────────────────── user actions ─────────────────────────

  startCamera(): void {
    this.voice.unlock();
    this.dispatch({ type: 'START_CAMERA' });
  }

  retry(): void {
    this.dispatch({ type: 'RETRY' });
  }

  pause(): void {
    this.dispatch({ type: 'PAUSE' });
  }

  resume(): void {
    this.voice.unlock();
    this.dispatch({ type: 'RESUME' });
  }

  confirmResume(): void {
    this.dispatch({ type: 'CONFIRM_RESUME' });
  }

  finishNow(): void {
    this.dispatch({ type: 'FINISH', reason: 'user' });
  }

  repeatCue(): void {
    const issue = this.quality?.primaryIssue;
    const cue = isLivePhase(this.state.phase) && this.state.phase !== 'recording' ? setupCueFor(issue, this.protocol.cameraSetup.view) : null;
    if (cue) this.voice.say(cue, { interrupt: true });
    else this.voice.repeat();
    this.emit(true);
  }

  toggleMute(): void {
    this.muted = !(this.voice.state()?.settings.muted ?? this.muted);
    this.voice.setMuted(this.muted);
    if (this.muted) this.voice.stop();
    this.emit(true);
  }

  async switchCamera(deviceId?: string): Promise<void> {
    if (deviceId) {
      this.deviceId = deviceId;
    } else {
      this.deviceId = null;
      this.facing = this.cameraInfo?.facing === 'environment' || this.facing === 'environment' ? 'user' : 'environment';
    }
    this.dispatch({ type: 'SWITCH_CAMERA' });
  }

  useModel(variant: PoseModelVariant): void {
    storeModelPreference(variant);
    if (variant === this.modelVariant && this.engine.ready) return;
    this.modelVariant = variant;
    if (this.state.phase === 'explain') {
      this.emit(true);
      return;
    }
    this.lowFps = null;
    this.lowFpsSince = null;
    this.dispatch({ type: 'USE_MODEL' });
  }

  /** Leave without finishing: keep the session as paused so it can be resumed within 72 h. */
  async leave(): Promise<void> {
    if (!this.state.hasRecording || this.released) return;
    this.released = true;
    if (this.recorder.recording) this.recorder.endSegment(true);
    await this.checkpoint('paused', 'user_paused', true);
  }

  /** Discard the stored session (status abandoned; frames are dropped to free space). */
  async discard(): Promise<void> {
    this.released = true;
    if (this.recorder.recording) this.recorder.endSegment(true);
    await this.writeChain.catch(() => undefined);
    try {
      const existing = await this.store.get(this.clientSessionId);
      if (existing) {
        await this.store.markStatus(this.clientSessionId, 'abandoned', { session: { ...existing.session, frames: [] }, completedRepCount: 0 });
      }
    } catch {
      /* nothing stored */
    }
  }

  // ───────────────────────── state machine ─────────────────────────

  private dispatch(event: CaptureEvent): void {
    const prev = this.state;
    const next = captureReducer(prev, event);
    if (next === prev) return;
    this.state = next;
    if (next.phase !== prev.phase) this.onPhaseChange(prev, next, event);
    this.emit(true);
  }

  private onPhaseChange(prev: CaptureState, next: CaptureState, event: CaptureEvent): void {
    const from = prev.phase;
    const to = next.phase;

    // Leaving recording: close the segment (discarding the in-progress rep unless finishing) and checkpoint.
    if (from === 'recording' && to !== 'recording') {
      this.stopCheckpointTimer();
      this.lastRecordingPt = null;
      if (to !== 'finishing') {
        this.recorder.endSegment(true);
        this.tailUntilPt = null;
      }
    }

    if (!isLivePhase(to)) this.engine.stopLoop();

    switch (to) {
      case 'requesting':
        void this.acquireCamera();
        break;
      case 'initializing_camera':
        void this.waitForVideo();
        break;
      case 'loading_model':
        void this.loadModel();
        break;
      case 'setup':
      case 'revalidating':
        this.pipeline?.reset();
        this.setupCues.reset();
        this.ensureLoop();
        this.updateGeometryMismatch();
        break;
      case 'countdown':
        this.countdownStartedAt = performance.now();
        this.voice.say('countdown', { interrupt: true });
        this.ensureLoop();
        break;
      case 'recording':
        this.countdownStartedAt = null;
        this.beginRecording(prev);
        break;
      case 'paused':
        this.pipeline?.reset();
        this.ensureLoop();
        if (next.pauseReason === 'tracking_lost') {
          this.voice.say('tracking_lost', { interrupt: true });
          this.checkpoint('paused', 'tracking_lost');
        } else {
          this.voice.say('assessment_paused', { interrupt: true });
          this.checkpoint('paused', 'user_paused');
        }
        break;
      case 'interrupted': {
        const reason = event.type === 'INTERRUPT' ? event.reason : 'error';
        this.camera.stop();
        if (this.video) this.video.srcObject = null;
        this.overlay?.draw(null);
        if (document.visibilityState === 'visible' && reason !== 'visibility_hidden' && reason !== 'page_hidden') {
          this.voice.say('camera_unavailable', { interrupt: true });
        } else {
          this.voice.stop();
        }
        if (next.hasRecording) this.checkpoint('interrupted', reason);
        break;
      }
      case 'finishing':
        void this.finish(next.finishReason ?? 'user');
        break;
      case 'done':
        this.camera.stop();
        this.engine.close();
        this.options.onDone(this.clientSessionId);
        break;
      case 'denied':
      case 'no_camera':
      case 'in_use':
        this.camera.stop();
        break;
      case 'error':
        if (next.error?.source === 'camera') this.camera.stop();
        break;
      default:
        break;
    }
  }

  private interrupt(reason: InterruptionReason): void {
    this.dispatch({ type: 'INTERRUPT', reason });
  }

  // ───────────────────────── effects ─────────────────────────

  private async acquireCamera(): Promise<void> {
    const epoch = this.epoch;
    try {
      this.engine.stopLoop();
      const info = await this.camera.start({ deviceId: this.deviceId, facing: this.facing });
      if (epoch !== this.epoch || this.state.phase !== 'requesting') {
        if (epoch !== this.epoch) this.camera.stop();
        return;
      }
      this.cameraInfo = info;
      if (info.facing) this.facing = info.facing;
      if (this.video) this.attachVideo(this.video);
      this.dispatch({ type: 'CAMERA_READY' });
      void this.camera.listDevices().then((d) => {
        this.devices = d;
        this.emit();
      });
    } catch (err) {
      if (epoch !== this.epoch) return;
      const info = err instanceof CameraError ? err.info : mapCameraError(err);
      this.dispatch({ type: 'CAMERA_FAILED', error: info });
    }
  }

  private async waitForVideo(): Promise<void> {
    const epoch = this.epoch;
    const started = performance.now();
    while (epoch === this.epoch && this.state.phase === 'initializing_camera') {
      const v = this.video;
      if (v && v.srcObject !== this.camera.mediaStream && this.camera.mediaStream) this.attachVideo(v);
      if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
        const geometry: VideoGeometry = { width: v.videoWidth, height: v.videoHeight, mirrored: this.cameraInfo?.mirrored ?? false };
        if (this.cameraInfo) this.cameraInfo = { ...this.cameraInfo, width: v.videoWidth, height: v.videoHeight };
        if (!this.pipeline) this.pipeline = new LivePipeline({ type: this.protocol.type, view: this.protocol.cameraSetup.view }, geometry);
        else this.pipeline.setVideo(geometry);
        this.sampler.reset();
        const ready = (await this.engine.whenReady()) && this.engine.model === this.modelVariant;
        if (epoch !== this.epoch) return;
        this.dispatch({ type: 'VIDEO_READY', modelReady: ready });
        return;
      }
      if (performance.now() - started > VIDEO_READY_TIMEOUT_MS) {
        this.dispatch({ type: 'CAMERA_FAILED', error: { kind: 'unknown', name: 'VideoTimeout', detail: 'The camera did not deliver any frames' } });
        return;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  private async loadModel(): Promise<void> {
    const epoch = this.epoch;
    const variant = this.modelVariant;
    this.modelProgress = null;
    try {
      await this.engine.load(variant, (p) => {
        this.modelProgress = p;
        this.emit();
      });
      if (epoch !== this.epoch) return;
      this.dispatch({ type: 'MODEL_READY' });
    } catch (err) {
      if (epoch !== this.epoch) return;
      const e = err instanceof PoseLoadError ? err : toPoseLoadError(err, 'init');
      this.dispatch({ type: 'MODEL_FAILED', kind: e.kind, detail: e.detail });
    }
  }

  private ensureLoop(): void {
    const video = this.video;
    if (!video || this.engine.running || !this.camera.active) return;
    if (!this.engine.ready) {
      void this.engine.whenReady().then((ok) => {
        if (ok && isLivePhase(this.state.phase)) this.ensureLoop();
      });
      return;
    }
    this.engine.start(video, this.onPose, () => this.interrupt('error'));
    this.startFpsWatch();
  }

  private beginRecording(prev: CaptureState): void {
    const pipeline = this.pipeline;
    if (!pipeline) return;
    const pt = performance.now() - this.pageT0;
    const resumed = this.recorder.frameCount > 0 || prev.hasRecording;
    if (!this.startedAt) {
      this.startedAt = new Date().toISOString();
      this.recorder.init.startedAt = this.startedAt;
    }
    pipeline.freezeTorsoLength(this.lastTorsoLength);
    this.recorder.beginSegment(pt, pipeline.geometry);
    this.lastRecordingPt = null;
    if (resumed && this.recorder.completedReps > 0) this.voice.say('assessment_resumed', { interrupt: true });
    this.checkpoint('recording');
    this.startCheckpointTimer();
  }

  private lastTorsoLength: number | null = null;
  private frameCount = 0;

  /** Per-frame handler (RAW detector output). */
  private onPose = (r: RawPoseResult): void => {
    const pipeline = this.pipeline;
    const video = this.video;
    if (!pipeline || !video || !isLivePhase(this.state.phase)) return;

    // Orientation or resolution change: restart the live state; during recording this is a tracking loss.
    const g = pipeline.geometry;
    if (video.videoWidth > 0 && (video.videoWidth !== g.width || video.videoHeight !== g.height)) {
      pipeline.setVideo({ width: video.videoWidth, height: video.videoHeight, mirrored: g.mirrored });
      this.sampler.reset();
      if (this.state.phase === 'recording') this.dispatch({ type: 'TRACKING_LOST' });
      this.updateGeometryMismatch();
      return;
    }

    this.frameCount++;
    const pt = r.ts - this.pageT0;
    const raw: PoseFrame = { t: pt, landmarks: r.landmarks, world: r.world };
    const phase = this.state.phase;
    const expectStill = phase !== 'recording';
    const stats = this.sampler.maybeSample(video, pt, performance.now(), personBoxFromLandmarks(r.landmarks));
    if (stats) pipeline.pushStats(stats);
    const res = pipeline.push(raw, expectStill);
    this.quality = res.quality;
    this.passingForMs = res.passingForMs;
    this.tracking = { status: res.tracking.status, confidence: res.tracking.confidence, lowerLimbConfidence: res.tracking.lowerLimbConfidence };
    if (res.tracking.torsoLengthPx) this.lastTorsoLength = res.tracking.torsoLengthPx;
    this.overlay?.draw(res.smoothed.landmarks);

    switch (phase) {
      case 'setup':
      case 'revalidating':
      case 'paused': {
        const allowGate = !(phase === 'revalidating' && this.geometryMismatch) && !(phase === 'paused' && this.state.pauseReason === 'user');
        if (res.gateOpen && allowGate && !this.state.gateOpen) this.dispatch({ type: 'GATE_OPEN' });
        else if ((!res.gateOpen || !allowGate) && this.state.gateOpen) this.dispatch({ type: 'GATE_CLOSED' });
        if (!res.gateOpen && !(phase === 'paused' && this.state.pauseReason === 'user')) {
          const cue = this.setupCues.next(setupCueFor(res.quality?.primaryIssue, this.protocol.cameraSetup.view), pt);
          if (cue) this.voice.say(cue, { dropIfBusy: true });
        }
        break;
      }
      case 'countdown':
        if (!res.gateOpen) this.dispatch({ type: 'GATE_CLOSED' });
        else if (this.countdownStartedAt !== null && performance.now() - this.countdownStartedAt >= COUNTDOWN_MS) {
          this.dispatch({ type: 'COUNTDOWN_DONE' });
        }
        break;
      case 'recording':
        this.onRecordingFrame(raw, res);
        break;
      default:
        break;
    }
    this.emit();
  };

  private onRecordingFrame(raw: PoseFrame, res: ReturnType<LivePipeline['push']>): void {
    if (res.lost) {
      // Never pretend tracking continued: pause, drop the in-progress rep, keep completed reps.
      this.dispatch({ type: 'TRACKING_LOST' });
      return;
    }
    if (this.lastRecordingPt !== null) this.recordingMs += Math.min(200, Math.max(0, raw.t - this.lastRecordingPt));
    this.lastRecordingPt = raw.t;
    const { events, newReps } = this.recorder.push(raw, res.smoothed);
    const n = this.recorder.completedReps;
    const required = this.protocol.requiredReps;
    const running = this.protocol.type === 'running';
    if (newReps.length) {
      this.checkpoint('recording');
      if (!running) {
        const repEvent = events.find((e) => e.kind === 'rep_completed');
        const form = repEvent ? formCueFor(repEvent, this.protocol.type, this.protocol.liveCues) : null;
        for (const cue of repCues(n, required, this.protocol.type, form, this.protocol.liveCues)) {
          this.voice.say(cue, { dropIfBusy: cue.startsWith('rep_') || cue === 'last_rep' });
        }
        if (n >= required && this.tailUntilPt === null) this.tailUntilPt = raw.t + FINISH_TAIL_MS;
      }
    }
    if (running && this.tailUntilPt === null && this.recordingMs >= RUNNING_TARGET_MS && n >= required) this.tailUntilPt = raw.t;
    if (this.tailUntilPt !== null && raw.t >= this.tailUntilPt) {
      this.dispatch({ type: 'FINISH', reason: running ? 'duration' : 'reps' });
      return;
    }
    if (this.recordingMs >= this.protocol.maxDurationSec * 1000) this.dispatch({ type: 'FINISH', reason: 'duration' });
  }

  private updateGeometryMismatch(): void {
    const g = this.pipeline?.geometry;
    const stored = this.recorder.init.video;
    const hasFrames = this.recorder.frameCount > 0;
    this.geometryMismatch =
      !!g && hasFrames && stored.width > 0 && stored.height > 0 && Math.abs(g.width / g.height - stored.width / stored.height) > 0.01;
  }

  private async finish(reason: FinishReason): Promise<void> {
    const epoch = this.epoch;
    if (this.recorder.recording) this.recorder.endSegment(false);
    this.tailUntilPt = null;
    this.engine.stopLoop();
    if (reason !== 'user' || this.recorder.completedReps > 0) this.voice.say('assessment_complete');
    const now = new Date().toISOString();
    const session = this.recorder.finalSession(now);
    const cp: SessionCheckpoint = {
      clientSessionId: this.clientSessionId,
      type: this.protocol.type,
      protocolVersion: PROTOCOL_VERSION,
      status: 'processing',
      startedAt: this.startedAt ?? session.startedAt,
      updatedAt: now,
      completedRepCount: this.recorder.completedReps,
      session,
    };
    try {
      await this.writeChain.catch(() => undefined);
      const write = this.store.save(cp);
      this.writeChain = write.catch(() => undefined);
      await write;
      if (epoch !== this.epoch) return;
      this.dispatch({ type: 'SAVED' });
    } catch (err) {
      if (epoch !== this.epoch) return;
      this.dispatch({ type: 'SAVE_FAILED', detail: err instanceof Error ? err.message : 'The browser could not store the session' });
    }
  }

  /**
   * Serialized checkpoint write (frames only through the last completed rep). Skips identical consecutive
   * writes (the 2 s timer has nothing new to store between reps).
   */
  private checkpoint(status: SessionStatus, reason?: InterruptionReason, force = false): Promise<void> {
    if (!this.state.hasRecording && status !== 'recording') return Promise.resolve();
    if (this.released && !force) return this.writeChain;
    const reps = this.recorder.completedReps;
    const key = `${status}|${reason ?? ''}|${reps}`;
    if (!force && key === this.lastWrittenKey) return this.writeChain;
    this.lastWrittenKey = key;
    const now = new Date().toISOString();
    const session = this.recorder.checkpointSession();
    const cp: SessionCheckpoint = {
      clientSessionId: this.clientSessionId,
      type: this.protocol.type,
      protocolVersion: PROTOCOL_VERSION,
      status,
      startedAt: this.startedAt ?? session.startedAt,
      updatedAt: now,
      completedRepCount: reps,
      session,
    };
    if (reason) cp.interruption = { reason, at: now };
    this.writeChain = this.writeChain
      .then(() => this.store.save(cp))
      .then(
        () => {
          if (this.saveWarning) {
            this.saveWarning = null;
            this.emit();
          }
        },
        () => {
          this.lastWrittenKey = '';
          this.saveWarning = 'Progress could not be saved on this device. Keep this page open until the assessment finishes.';
          this.emit();
        },
      );
    return this.writeChain;
  }

  private startCheckpointTimer(): void {
    this.stopCheckpointTimer();
    this.checkpointTimer = setInterval(() => void this.checkpoint('recording'), CHECKPOINT_INTERVAL_MS);
  }

  private stopCheckpointTimer(): void {
    if (this.checkpointTimer) clearInterval(this.checkpointTimer);
    this.checkpointTimer = null;
  }

  /** Sustained low frame rate (< 12 fps for 5 s) suggests plugging in or the lighter model. */
  private startFpsWatch(): void {
    if (this.fpsTimer) return;
    this.fpsTimer = setInterval(() => {
      if (!isLivePhase(this.state.phase) || !this.engine.running) {
        this.lowFpsSince = null;
        return;
      }
      const { fps } = this.engine.stats();
      const now = performance.now();
      if (fps > 0 && fps < LOW_FPS) {
        this.lowFpsSince ??= now;
        if (now - this.lowFpsSince >= LOW_FPS_SUSTAIN_MS) this.lowFps = { fps: Math.round(fps) };
      } else if (fps >= LOW_FPS + 3) {
        this.lowFpsSince = null;
        this.lowFps = null;
      }
      this.emit();
    }, 1000);
  }

  private stopTimers(): void {
    this.stopCheckpointTimer();
    if (this.fpsTimer) clearInterval(this.fpsTimer);
    this.fpsTimer = null;
  }
}
