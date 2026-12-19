/**
 * scripts/fetch-models.mjs (run by the app image build) must only ever write the pose models the app was tested
 * with: each file is pinned to a SHA-256 that equals the committed copy in apps/app/public/models, and anything
 * else is refused (supply-chain finding: the models used to come from "latest" URLs without a check).
 * Downloads are simulated; nothing here touches the network.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MODELS, MODELS_DIR, fetchModels, sha256Hex, verifyModel } from '../scripts/fetch-models.mjs';

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});
const tempDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mg-fetch-models-'));
  tempDirs.push(dir);
  return dir;
};

const committed = Object.fromEntries(Object.keys(MODELS).map((file) => [file, readFileSync(path.join(MODELS_DIR, file))]));

/** A fetch stand-in that serves `bodies[url]` and records the requested URLs. */
function fakeFetch(bodies: Record<string, Uint8Array | number>): { fetchImpl: typeof fetch; requested: string[] } {
  const requested: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    const body = bodies[url];
    if (body === undefined || typeof body === 'number') return new Response('missing', { status: typeof body === 'number' ? body : 404 });
    return new Response(Uint8Array.from(body));
  }) as typeof fetch;
  return { fetchImpl, requested };
}

const quiet = (): void => {};

describe('fetch-models: pinned pose models', () => {
  it('pins exactly the two models the app loads, from the MediaPipe bucket', () => {
    expect(Object.keys(MODELS).sort()).toEqual(['pose_landmarker_full.task', 'pose_landmarker_lite.task']);
    for (const { url, sha256 } of Object.values(MODELS)) {
      expect(url).toMatch(/^https:\/\/storage\.googleapis\.com\/mediapipe-models\/pose_landmarker\//);
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    // Versioned where a version serves the tested file (for the full model only "latest" does; its pin protects it).
    expect(MODELS['pose_landmarker_lite.task'].url).toContain('/float16/1/');
  });

  it('pins the committed (tested) copies', () => {
    for (const [file, bytes] of Object.entries(committed)) {
      expect(sha256Hex(bytes), file).toBe(MODELS[file].sha256);
      expect(() => verifyModel(file, bytes)).not.toThrow();
    }
  });

  it('rejects any other content', () => {
    const file = 'pose_landmarker_lite.task';
    const flipped = Buffer.from(committed[file]);
    flipped[flipped.length >> 1] ^= 0xff;
    expect(() => verifyModel(file, flipped)).toThrow(/does not match the pinned/);
    expect(() => verifyModel(file, committed[file].subarray(0, 1_000_000))).toThrow(/does not match the pinned/);
    expect(() => verifyModel('pose_landmarker_heavy.task', committed[file])).toThrow(/not a pinned model/);
  });

  it('downloads and writes verified models', async () => {
    const dir = tempDir();
    const { fetchImpl, requested } = fakeFetch(Object.fromEntries(Object.entries(MODELS).map(([file, m]) => [m.url, committed[file]])));
    await expect(fetchModels({ dir, fetchImpl, log: quiet })).resolves.toBe(true);
    expect(requested.sort()).toEqual(Object.values(MODELS).map((m) => m.url).sort());
    for (const file of Object.keys(MODELS)) expect(sha256Hex(readFileSync(path.join(dir, file)))).toBe(MODELS[file].sha256);
    // A second run finds both verified and downloads nothing.
    const again = fakeFetch({});
    await expect(fetchModels({ dir, fetchImpl: again.fetchImpl, log: quiet })).resolves.toBe(true);
    expect(again.requested).toEqual([]);
  });

  it('refuses a tampered or failed download and writes nothing', async () => {
    const dir = tempDir();
    const lite = MODELS['pose_landmarker_lite.task'];
    const full = MODELS['pose_landmarker_full.task'];
    const tampered = Buffer.from(committed['pose_landmarker_lite.task']);
    tampered[0] ^= 0xff;
    const { fetchImpl } = fakeFetch({ [lite.url]: tampered, [full.url]: 503 });
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args.join(' '));
    try {
      await expect(fetchModels({ dir, fetchImpl, log: quiet })).resolves.toBe(false);
    } finally {
      console.error = original;
    }
    expect(readdirSync(dir)).toEqual([]);
    expect(errors.join('\n')).toMatch(/pose_landmarker_lite\.task: SHA-256 .* does not match/);
    expect(errors.join('\n')).toMatch(/pose_landmarker_full\.task: HTTP 503/);
  });

  it('replaces a present file that is not the pinned model', async () => {
    const dir = tempDir();
    const file = 'pose_landmarker_lite.task';
    writeFileSync(path.join(dir, file), Buffer.alloc(2_000_000, 1));
    writeFileSync(path.join(dir, 'pose_landmarker_full.task'), committed['pose_landmarker_full.task']);
    const { fetchImpl, requested } = fakeFetch({ [MODELS[file].url]: committed[file] });
    await expect(fetchModels({ dir, fetchImpl, log: quiet })).resolves.toBe(true);
    expect(requested).toEqual([MODELS[file].url]);
    expect(sha256Hex(readFileSync(path.join(dir, file)))).toBe(MODELS[file].sha256);
    expect(existsSync(path.join(dir, `${file}.download`))).toBe(false);
  });
});
