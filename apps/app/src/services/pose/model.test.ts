import { describe, expect, it } from 'vitest';
import { toPoseLoadError } from './errors';
import { formatModelProgress, ModelFetchError, parseContentLength, readWithProgress, type ModelProgress } from './model';
import { isMediapipeInfoLine, toCoreLandmarks } from './engine';
import { isLowEndDevice } from './device';

function streamResponse(chunks: number[], contentLength: string | null): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(7));
      controller.close();
    },
  });
  const headers = new Headers();
  if (contentLength !== null) headers.set('Content-Length', contentLength);
  return new Response(body, { headers });
}

describe('model download progress', () => {
  it('parses Content-Length strictly', () => {
    expect(parseContentLength('9398198')).toBe(9398198);
    expect(parseContentLength(' 42 ')).toBe(42);
    expect(parseContentLength('0')).toBeNull();
    expect(parseContentLength('-5')).toBeNull();
    expect(parseContentLength('12abc')).toBeNull();
    expect(parseContentLength(null)).toBeNull();
  });

  it('reports real byte progress chunk by chunk and assembles the bytes', async () => {
    const seen: ModelProgress[] = [];
    const bytes = await readWithProgress(streamResponse([1000, 2000, 500], '3500'), (p) => seen.push(p), false);
    expect(bytes.byteLength).toBe(3500);
    expect(bytes[3499]).toBe(7);
    expect(seen.map((p) => p.loaded)).toEqual([0, 1000, 3000, 3500]);
    expect(seen.every((p) => p.total === 3500)).toBe(true);
  });

  it('never shows more than 100 % when the length does not match (compressed responses)', async () => {
    const seen: ModelProgress[] = [];
    await readWithProgress(streamResponse([800, 800], '1000'), (p) => seen.push(p), false);
    expect(seen[seen.length - 1]).toMatchObject({ loaded: 1600, total: null });
    const unknown: ModelProgress[] = [];
    await readWithProgress(streamResponse([10, 10], null), (p) => unknown.push(p), true);
    expect(unknown.every((p) => p.total === null && p.fromCache)).toBe(true);
  });

  it('formats progress in megabytes', () => {
    expect(formatModelProgress({ loaded: 3_100_000, total: 9_398_198 })).toBe('3.1 of 9.4 MB');
    expect(formatModelProgress({ loaded: 2_500_000, total: null })).toBe('2.5 MB');
  });
});

describe('pose engine helpers', () => {
  it('drops only the MediaPipe start-up INFO line that the runtime prints as an error', () => {
    expect(isMediapipeInfoLine(['INFO: Created TensorFlow Lite XNNPACK delegate for CPU.'])).toBe(true);
    expect(isMediapipeInfoLine(['Model failed to load'])).toBe(false);
    expect(isMediapipeInfoLine(['INFO: Created TensorFlow Lite XNNPACK delegate for CPU.', new Error('x')])).toBe(false);
  });

  it('maps load failures to honest states', () => {
    expect(toPoseLoadError(new ModelFetchError('Failed to fetch', null, true), 'fetch').kind).toBe('offline');
    expect(toPoseLoadError(new ModelFetchError('HTTP 404', 404, false), 'fetch').kind).toBe('network');
    expect(toPoseLoadError(new Error('Failed to obtain WebGL context from the provided canvas'), 'init').kind).toBe('webgl_unsupported');
    expect(toPoseLoadError(new Error('boom'), 'init').kind).toBe('init');
  });

  it('converts MediaPipe landmarks (dropping presence) and rejects incomplete poses', () => {
    const pts = Array.from({ length: 33 }, (_, i) => ({ x: i / 33, y: 0.5, z: 0, visibility: 0.9, presence: 0.8 }));
    const out = toCoreLandmarks(pts)!;
    expect(out).toHaveLength(33);
    expect(Object.keys(out[0]!)).toEqual(['x', 'y', 'z', 'visibility']);
    expect(toCoreLandmarks([])).toBeNull();
    expect(toCoreLandmarks(undefined)).toBeNull();
  });

  it('picks the lite model on low-end devices', () => {
    expect(isLowEndDevice({ hardwareConcurrency: 4 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 16, deviceMemory: 8 })).toBe(false);
  });
});
