/**
 * Records RAW frames into a RecordedSession and keeps completed reps (unit-tested).
 *
 * Session time: the first recorded frame is t = 0. Each later recording segment (after a pause, tracking loss or
 * interruption) starts RESUME_GAP_MS after the last kept frame. No frames are ever synthesised for the gap; the
 * analysis treats gaps > 200 ms as missing data. A fixed gap (instead of wall-clock time) keeps a session resumed
 * hours later from creating an enormous empty interval.
 */
import {
  createLiveRepCounter,
  type AssessmentType,
  type CameraView,
  type LiveRepCounter,
  type LiveRepEvent,
  type PoseFrame,
  type RecordedSession,
  type RepSegment,
  type SmoothedFrame,
  type VideoGeometry,
} from '@moveguard/core';
import { framesThroughLastRep } from '../../../services/session/rules';

export const RESUME_GAP_MS = 1000;

export interface RecorderInit {
  clientSessionId: string;
  type: AssessmentType;
  protocolVersion: string;
  view: CameraView;
  startedAt: string;
  video: VideoGeometry;
  painReported: boolean;
}

export class SessionRecorder {
  private frames: PoseFrame[];
  private reps: RepSegment[];
  private counter: LiveRepCounter | null = null;
  private offset = 0;
  private segmentOpen = false;
  readonly init: RecorderInit;

  constructor(init: RecorderInit, existing?: RecordedSession) {
    this.init = { ...init };
    // Resume: keep only frames through the last completed rep (the in-progress rep was never valid).
    this.reps = existing ? existing.reps.map((r) => ({ ...r, events: { ...r.events } })) : [];
    this.frames = existing ? framesThroughLastRep(existing.frames, this.reps) : [];
  }

  get completedReps(): number {
    return this.reps.length;
  }

  get frameCount(): number {
    return this.frames.length;
  }

  get lastT(): number | null {
    return this.frames.length ? this.frames[this.frames.length - 1]!.t : null;
  }

  get repSegments(): readonly RepSegment[] {
    return this.reps;
  }

  get recording(): boolean {
    return this.segmentOpen;
  }

  /** The camera geometry can change between segments (camera switch); the newest one is stored. */
  setVideo(video: VideoGeometry): void {
    this.init.video = { ...video };
  }

  /** Start a recording segment at pipeline time `pipelineT`, with a fresh live rep counter. */
  beginSegment(pipelineT: number, video: VideoGeometry): void {
    const last = this.lastT;
    const startT = last === null ? 0 : last + RESUME_GAP_MS;
    this.offset = startT - pipelineT;
    this.counter = createLiveRepCounter(this.init.type, video);
    this.segmentOpen = true;
    this.setVideo(video);
  }

  /**
   * Drop everything recorded so far (running: metrics such as cadence and step-time asymmetry need one continuous
   * take, so a resumed run starts again instead of being stitched to the earlier one).
   */
  restartTake(): void {
    this.frames = [];
    this.reps = [];
    this.offset = 0;
  }

  /** Session time for a pipeline time in the current segment. */
  toSessionT(pipelineT: number): number {
    return pipelineT + this.offset;
  }

  /**
   * Record one RAW frame (and feed its smoothed twin to the live counter, which decides floor contact on the raw
   * ankles). Returns live events in session time.
   * `countable` false (a tracking failure): the frame is kept for the offline analysis but never counts a rep.
   */
  push(raw: PoseFrame, smoothed: SmoothedFrame, countable = true): { events: LiveRepEvent[]; newReps: RepSegment[] } {
    if (!this.segmentOpen || !this.counter) return { events: [], newReps: [] };
    const t = this.toSessionT(raw.t);
    const last = this.lastT;
    if (last !== null && t <= last) return { events: [], newReps: [] };
    const frame: PoseFrame = { t, landmarks: raw.landmarks, world: raw.world };
    this.frames.push(frame);
    if (!countable) return { events: [], newReps: [] };
    const events = this.counter.push({ ...smoothed, t }, frame);
    const newReps: RepSegment[] = [];
    for (const ev of events) {
      if ((ev.kind === 'rep_completed' || ev.kind === 'strike') && ev.rep) {
        const rep: RepSegment = { ...ev.rep, events: { ...ev.rep.events }, index: this.reps.length };
        this.reps.push(rep);
        newReps.push(rep);
      }
    }
    return { events, newReps };
  }

  /**
   * End the current segment. With `discardInProgress` (pause, tracking loss, interruption) frames after the last
   * completed rep are dropped, so a half-finished rep never reaches the analysis.
   */
  endSegment(discardInProgress: boolean): void {
    this.segmentOpen = false;
    this.counter = null;
    if (discardInProgress) this.discardInProgress();
  }

  discardInProgress(): void {
    if (!this.reps.length) {
      this.frames = [];
      return;
    }
    this.frames = framesThroughLastRep(this.frames, this.reps);
  }

  private base(): Omit<RecordedSession, 'frames' | 'reps'> {
    const { clientSessionId, type, protocolVersion, view, startedAt, video, painReported } = this.init;
    return { clientSessionId, type, protocolVersion, view, startedAt, video: { ...video }, painReported };
  }

  /** Safe checkpoint: frames only through the end of the last completed rep. */
  checkpointSession(): RecordedSession {
    return { ...this.base(), frames: framesThroughLastRep(this.frames, this.reps), reps: this.reps.map((r) => ({ ...r })) };
  }

  /** Final session: every recorded frame (the offline analysis is authoritative for segmentation). */
  finalSession(completedAt: string): RecordedSession {
    return { ...this.base(), completedAt, frames: this.frames.slice(), reps: this.reps.map((r) => ({ ...r })) };
  }
}
