import { describe, expect, it } from 'vitest';
import { CHECKPOINT_INTERVAL_MS } from './controller';
import { CheckpointPolicy, RUNNING_CHECKPOINT_MS } from './checkpointPolicy';

/** Simulates the controller: a write request per foot strike plus the periodic timer; counts actual writes. */
function writesDuring(type: 'running' | 'squat', durationMs: number, repEveryMs: number): number {
  const policy = new CheckpointPolicy(type);
  let writes = 0;
  const events: number[] = [];
  for (let t = repEveryMs; t <= durationMs; t += repEveryMs) events.push(t);
  for (let t = CHECKPOINT_INTERVAL_MS; t <= durationMs; t += CHECKPOINT_INTERVAL_MS) events.push(t);
  events.sort((a, b) => a - b);
  for (const t of events) {
    if (policy.due(t)) {
      policy.written(t);
      writes++;
    }
  }
  return writes;
}

describe('checkpoint policy', () => {
  it('writes a 60 s run at most every 5 s instead of after every foot strike', () => {
    // about 170 steps per minute: a strike every 353 ms, about 170 strikes
    const writes = writesDuring('running', 60_000, 353);
    expect(writes).toBeLessThanOrEqual(15);
    expect(writes).toBeGreaterThanOrEqual(60_000 / RUNNING_CHECKPOINT_MS - 1);
  });

  it('keeps one checkpoint per completed rep for rep-based assessments', () => {
    const policy = new CheckpointPolicy('squat');
    for (const t of [1000, 1100, 1200]) expect(policy.due(t)).toBe(true);
  });

  it('a status change written meanwhile restarts the running interval', () => {
    const policy = new CheckpointPolicy('running');
    expect(policy.due(0)).toBe(true);
    policy.written(0);
    expect(policy.due(4999)).toBe(false);
    policy.written(3000); // e.g. a tracking-lost pause
    expect(policy.due(7999)).toBe(false);
    expect(policy.due(8000)).toBe(true);
  });
});
