#!/usr/bin/env node
// @ts-check
/**
 * Downloads the MediaPipe Pose Landmarker models (Apache-2.0, published by Google) into apps/app/public/models.
 * Self-hosting keeps pose inference on our own origin. Re-run safely; files that already match are kept.
 *
 * Every model is pinned to the SHA-256 of the file the app was tested with (the copies committed in
 * apps/app/public/models; infra/fetch-models.test.ts checks that they match). A download with any other content
 * is refused and nothing is written, so a changed or tampered upstream file can never reach a build (the app
 * image runs this script). To move to a new model on purpose: download it, test the app with it, commit it and
 * update `url` and `sha256` below.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MODELS_DIR = path.resolve(here, '../apps/app/public/models');

/** @typedef {{ url: string, sha256: string }} PinnedModel */

/** @type {Readonly<Record<string, Readonly<PinnedModel>>>} */
export const MODELS = Object.freeze({
  'pose_landmarker_lite.task': Object.freeze({
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
  }),
  'pose_landmarker_full.task': Object.freeze({
    // Only the "latest" path serves the tested model: version 1 is an older, different file. The digest pins it,
    // so a future change upstream fails this script instead of changing the model.
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
    sha256: '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad',
  }),
});

/**
 * @param {Uint8Array} bytes
 * @returns {string} lower-case hex SHA-256
 */
export function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/**
 * Throws unless `bytes` is exactly the pinned model.
 * @param {string} file model file name (a key of MODELS)
 * @param {Uint8Array} bytes
 */
export function verifyModel(file, bytes) {
  const pinned = MODELS[file];
  if (!pinned) throw new Error(`${file}: not a pinned model`);
  const actual = sha256Hex(bytes);
  if (actual !== pinned.sha256) {
    throw new Error(`${file}: SHA-256 ${actual} does not match the pinned ${pinned.sha256} (${bytes.length} bytes)`);
  }
}

/**
 * Downloads every missing or different model. Returns false if any model could not be fetched or verified.
 * @param {{ dir?: string, fetchImpl?: typeof fetch, log?: (line: string) => void }} [options]
 * @returns {Promise<boolean>}
 */
export async function fetchModels({ dir = MODELS_DIR, fetchImpl = fetch, log = (line) => console.log(line) } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  let ok = true;
  for (const [file, { url }] of Object.entries(MODELS)) {
    const target = path.join(dir, file);
    if (fs.existsSync(target)) {
      try {
        verifyModel(file, fs.readFileSync(target));
        log(`[fetch-models] ${file}: present and verified`);
        continue;
      } catch {
        log(`[fetch-models] ${file}: present but not the pinned model; downloading it again`);
      }
    }
    try {
      const res = await fetchImpl(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      verifyModel(file, bytes);
      // Write next to the target and rename, so an interrupted run never leaves a partial model behind.
      const tmp = `${target}.download`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, target);
      log(`[fetch-models] ${file}: ${bytes.length} bytes, SHA-256 verified`);
    } catch (error) {
      console.error(`[fetch-models] ${file}: ${error instanceof Error ? error.message : String(error)}`);
      ok = false;
    }
  }
  return ok;
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = pathToFileURL(path.resolve(entry)).href;
  const b = import.meta.url;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMain() && !(await fetchModels())) process.exitCode = 1;
