/**
 * Thin, failure-tolerant bridge to the audio coach (services/audio, built by the coach agent).
 * Only catalogued cues allowed for the protocol (plus system cues) are spoken; the coach owns the no-overlap queue.
 */
import { getCue, type CueId } from '@moveguard/core';
import { getAudioCoach, type AudioCoach, type AudioCoachState, type SpeakOptions } from '../../../services/audio';

export function getCoachSafely(): AudioCoach | null {
  try {
    return getAudioCoach();
  } catch {
    return null;
  }
}

export interface SpokenCue {
  id: CueId;
  text: string;
}

export class CaptureVoice {
  private readonly coach: AudioCoach | null;
  private last: SpokenCue | null = null;

  constructor(
    private readonly allowed: readonly CueId[],
    coach: AudioCoach | null = getCoachSafely(),
  ) {
    this.coach = coach;
  }

  get available(): boolean {
    return !!this.coach;
  }

  get lastCue(): SpokenCue | null {
    return this.last;
  }

  state(): AudioCoachState | null {
    try {
      return this.coach?.getState() ?? null;
    } catch {
      return null;
    }
  }

  subscribe(listener: () => void): () => void {
    if (!this.coach) return () => undefined;
    try {
      return this.coach.subscribe(() => listener());
    } catch {
      return () => undefined;
    }
  }

  /** Call from a user gesture (autoplay policies). */
  unlock(): void {
    void this.coach?.unlock().catch(() => undefined);
  }

  /** Show (and, when audio is available and unmuted, speak) a catalogued cue. Unknown ids are ignored. */
  say(id: CueId, options?: SpeakOptions): SpokenCue | null {
    const cue = getCue(id);
    if (!cue || !this.allowed.includes(id)) return null;
    this.last = { id, text: cue.text };
    if (this.coach) {
      try {
        void this.coach.speakCue(id, options).catch(() => undefined);
      } catch {
        /* the coach reports its own errors in its state */
      }
    }
    return this.last;
  }

  repeat(): SpokenCue | null {
    return this.last ? this.say(this.last.id, { interrupt: true }) : null;
  }

  setMuted(muted: boolean): void {
    try {
      this.coach?.updateSettings({ muted });
    } catch {
      /* ignore */
    }
  }

  stop(): void {
    try {
      this.coach?.stop();
    } catch {
      /* ignore */
    }
  }
}
