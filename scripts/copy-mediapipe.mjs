#!/usr/bin/env node
/** Copies the MediaPipe Tasks Vision WASM runtime into apps/app/public/mediapipe/wasm (self-hosted; CSP-friendly). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pkgDir = [path.join(root, 'apps/app/node_modules/@mediapipe/tasks-vision'), path.join(root, 'node_modules/@mediapipe/tasks-vision')].find((d) =>
  fs.existsSync(path.join(d, 'wasm')),
);
if (!pkgDir) {
  console.error('[copy-mediapipe] @mediapipe/tasks-vision is not installed.');
  process.exit(1);
}
const src = path.join(pkgDir, 'wasm');
const dest = path.join(root, 'apps/app/public/mediapipe/wasm');
fs.mkdirSync(dest, { recursive: true });
let n = 0;
for (const f of fs.readdirSync(src)) {
  fs.copyFileSync(path.join(src, f), path.join(dest, f));
  n++;
}
console.log(`[copy-mediapipe] copied ${n} files to ${path.relative(root, dest)}`);
