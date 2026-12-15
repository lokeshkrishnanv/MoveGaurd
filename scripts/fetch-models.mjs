#!/usr/bin/env node
/**
 * Downloads the MediaPipe Pose Landmarker models (Apache-2.0, published by Google) into apps/app/public/models.
 * Self-hosting keeps pose inference on our own origin. Re-run safely; existing files are kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dest = path.resolve(here, '../apps/app/public/models');
const MODELS = {
  'pose_landmarker_lite.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
  'pose_landmarker_full.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
};

fs.mkdirSync(dest, { recursive: true });
for (const [file, url] of Object.entries(MODELS)) {
  const target = path.join(dest, file);
  if (fs.existsSync(target) && fs.statSync(target).size > 1_000_000) {
    console.log(`[fetch-models] ${file} already present (${fs.statSync(target).size} bytes)`);
    continue;
  }
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`[fetch-models] ${file}: HTTP ${res.status}`);
    process.exitCode = 1;
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1_000_000) {
    console.error(`[fetch-models] ${file}: unexpected size ${buf.length}`);
    process.exitCode = 1;
    continue;
  }
  fs.writeFileSync(target, buf);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  console.log(`[fetch-models] ${file}: ${buf.length} bytes sha256=${sha}`);
}
