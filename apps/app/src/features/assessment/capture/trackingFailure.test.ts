import { describe, expect, it } from 'vitest';
import { FAILURE_LOST_MS, TrackingFailureTracker } from './trackingFailure';

const ok = { failure: null, fastMovement: false } as const;
const glitch = { failure: 'glitch', fastMovement: false } as const;

describe('TrackingFailureTracker', () => {
  it('skips isolated glitches, and calls sustained failures a tracking loss', () => {
    const t = new TrackingFailureTracker();
    expect(t.update(ok, 0)).toBe('count');
    expect(t.update(glitch, 33)).toBe('skip');
    expect(t.unsure(100)).toBe(true);
    expect(t.update(ok, 66)).toBe('count');
    expect(t.update(glitch, 100)).toBe('skip');
    expect(t.update(glitch, 100 + FAILURE_LOST_MS)).toBe('skip');
    expect(t.update(glitch, 101 + FAILURE_LOST_MS)).toBe('lost');
    expect(t.unsure(2000)).toBe(false);
  });

  it('treats a visibility collapse as a loss at once, and fast movement as movement', () => {
    const t = new TrackingFailureTracker();
    expect(t.update({ failure: 'visibility_collapse', fastMovement: false }, 0)).toBe('lost');
    t.reset();
    expect(t.update({ failure: null, fastMovement: true }, 0)).toBe('count');
  });
});
