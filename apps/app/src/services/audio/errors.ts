/** Errors raised by audio providers; the AudioCoach reacts to each kind differently. */

/** Playback was refused because the browser needs a user gesture first (autoplay policy). */
export class AudioBlockedError extends Error {
  constructor(message = 'Audio needs a tap before it can play.') {
    super(message);
    this.name = 'AudioBlockedError';
  }
}

/** The audio output failed or changed (for example Bluetooth headphones disconnected). */
export class AudioOutputError extends Error {
  constructor(message = 'Audio output changed.') {
    super(message);
    this.name = 'AudioOutputError';
  }
}

/** Shown to the person when the output changed; coaching resumes on the next tap. */
export const OUTPUT_CHANGED_MESSAGE = 'Audio output changed. Tap to resume coaching.';
