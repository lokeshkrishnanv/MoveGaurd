import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_STALL_MS, FrameWatchdog, watchesFrames } from './frameWatchdog';
import type { CapturePhase } from './machine';

describe('watchesFrames', () => {
  it('watches only the countdown and the recording, and only while the page is visible', () => {
    expect(watchesFrames('recording', true)).toBe(true);
    expect(watchesFrames('countdown', true)).toBe(true);
    expect(watchesFrames('recording', false)).toBe(false);
    expect(watchesFrames('countdown', false)).toBe(false);
    const never: CapturePhase[] = ['explain', 'requesting', 'initializing_camera', 'loading_model', 'setup', 'revalidating', 'paused', 'interrupted', 'finishing', 'done', 'blocked'];
    for (const phase of never) expect([phase, watchesFrames(phase, true)]).toEqual([phase, false]);
  });
});

describe('FrameWatchdog (fake clock)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(initial = true) {
    let watching = initial;
    const onStall = vi.fn();
    const dog = new FrameWatchdog({ watching: () => watching, onStall, now: () => Date.now() });
    dog.start();
    return { dog, onStall, setWatching: (w: boolean) => (watching = w) };
  }

  /** Advance the clock while a camera delivers frames at `fps`. */
  function framesFor(dog: FrameWatchdog, ms: number, fps: number): void {
    const step = Math.round(1000 / fps);
    for (let t = 0; t < ms; t += step) {
      vi.advanceTimersByTime(step);
      dog.frame();
    }
  }

  it('reports a camera that stops delivering frames after about 3 s, once', () => {
    const { dog, onStall } = setup();
    framesFor(dog, 2000, 30);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FRAME_STALL_MS - 600);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1100);
    expect(onStall).toHaveBeenCalledTimes(1);
    dog.stop();
    vi.advanceTimersByTime(10_000);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it('stays quiet while frames keep arriving, even slowly (2 fps)', () => {
    const { dog, onStall } = setup();
    framesFor(dog, 20_000, 2);
    expect(onStall).not.toHaveBeenCalled();
  });

  it('never fires while not watched (paused, page hidden, model loading)', () => {
    const { onStall, setWatching } = setup(false);
    vi.advanceTimersByTime(30_000);
    expect(onStall).not.toHaveBeenCalled();
    // Watching again (recording resumed): the time spent unwatched does not count as a stall.
    setWatching(true);
    vi.advanceTimersByTime(FRAME_STALL_MS - 600);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1200);
    expect(onStall).toHaveBeenCalledTimes(1);
  });

  it('starts measuring again after a pause instead of counting stale frames', () => {
    const { dog, onStall, setWatching } = setup();
    framesFor(dog, 1000, 30);
    setWatching(false);
    vi.advanceTimersByTime(60_000);
    setWatching(true);
    vi.advanceTimersByTime(1000);
    expect(onStall).not.toHaveBeenCalled();
    dog.frame();
    framesFor(dog, 5000, 30);
    expect(onStall).not.toHaveBeenCalled();
  });

  it('does not mistake a long busy main thread for a stalled camera', () => {
    let now = 0;
    const onStall = vi.fn();
    const dog = new FrameWatchdog({ watching: () => true, onStall, now: () => now });
    dog.check();
    dog.frame();
    now = 400;
    dog.check();
    // A 4 s long task: the next check runs late, before the frames waiting behind it were processed.
    now = 4400;
    dog.check();
    expect(onStall).not.toHaveBeenCalled();
    now = 4500;
    dog.frame();
    now = 4900;
    dog.check();
    expect(onStall).not.toHaveBeenCalled();
    // With an idle main thread and no frames, it is a stall again.
    for (now = 5400; now <= 8000; now += 500) dog.check();
    expect(onStall).toHaveBeenCalledTimes(1);
  });
});
