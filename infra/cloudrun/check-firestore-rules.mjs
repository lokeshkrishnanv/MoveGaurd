#!/usr/bin/env node
// @ts-check
/**
 * Deploy preflight: the Cloud Firestore rules that are live in the target project must be exactly
 * firebase/firestore.rules (deny every client read and write). infra/cloudrun/deploy.sh and deploy.ps1
 * run this before deploying the API and stop when it fails, so the API never goes live on a database
 * that still has console defaults (for example test mode, which lets anyone read and write) or any
 * other ruleset.
 *
 *   GOOGLE_OAUTH_ACCESS_TOKEN="$(gcloud auth print-access-token)" \
 *     node infra/cloudrun/check-firestore-rules.mjs <firebase-project-id>
 *
 * Reads the released `cloud.firestore` ruleset through the Firebase Rules API
 * (firebaserules.releases.get and firebaserules.rulesets.get, for example roles/firebaserules.viewer).
 * The access token is read from the environment, never from the command line.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RULES_FILE = fileURLToPath(new URL('../../firebase/firestore.rules', import.meta.url));
const API = 'https://firebaserules.googleapis.com/v1';
const PROJECT_RE = /^[a-z][a-z0-9-]{4,38}[a-z0-9]$/;

/**
 * @typedef {{ ok: true, message: string } | { ok: false, message: string }} CheckResult
 * @typedef {(url: string, init: { headers: Record<string, string> }) => Promise<{ status: number, ok: boolean, json(): Promise<unknown> }>} FetchLike
 */

/**
 * Line endings and trailing whitespace do not change a ruleset's meaning; everything else counts.
 * @param {string} source
 * @returns {string}
 */
export function normalizeRules(source) {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .trim();
}

/**
 * @param {string} live
 * @param {string} expected
 * @returns {CheckResult}
 */
export function compareRules(live, expected) {
  const a = normalizeRules(live).split('\n');
  const b = normalizeRules(expected).split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return {
        ok: false,
        message:
          `The live Firestore rules differ from firebase/firestore.rules (first difference at line ${i + 1}).\n` +
          `  live:     ${JSON.stringify(a[i] ?? '<end of file>')}\n` +
          `  expected: ${JSON.stringify(b[i] ?? '<end of file>')}`,
      };
    }
  }
  return { ok: true, message: 'The live Firestore rules match firebase/firestore.rules.' };
}

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
function asRecord(value) {
  return value !== null && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value) : {};
}

/**
 * @param {{ projectId: string, token: string, fetch?: FetchLike, expected?: string }} options
 * @returns {Promise<CheckResult>}
 */
export async function checkFirestoreRules({ projectId, token, fetch: fetchImpl, expected }) {
  if (!PROJECT_RE.test(projectId)) return { ok: false, message: `Not a Firebase project id: ${JSON.stringify(projectId)}` };
  if (!token) return { ok: false, message: 'GOOGLE_OAUTH_ACCESS_TOKEN is empty (gcloud auth print-access-token).' };
  const doFetch = fetchImpl ?? /** @type {FetchLike} */ (/** @type {unknown} */ (globalThis.fetch));
  // Bill the Rules API calls to the target project rather than to the gcloud client's own project.
  const headers = { Authorization: `Bearer ${token}`, 'x-goog-user-project': projectId };
  const deployHint =
    `Create the (default) database in production mode (deny all) and deploy the repository rules first:\n` +
    `  npx firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project ${projectId}`;

  const release = await doFetch(`${API}/projects/${projectId}/releases/cloud.firestore`, { headers });
  if (release.status === 404) {
    return { ok: false, message: `No Firestore rules are released in ${projectId}.\n${deployHint}` };
  }
  if (!release.ok) {
    return {
      ok: false,
      message:
        `Could not read the Firestore rules release of ${projectId} (HTTP ${release.status}). The caller needs ` +
        'firebaserules.releases.get and firebaserules.rulesets.get (for example roles/firebaserules.viewer), and ' +
        'the Firebase Rules API (firebaserules.googleapis.com) must be enabled.',
    };
  }
  const rulesetName = asRecord(await release.json()).rulesetName;
  if (typeof rulesetName !== 'string' || !rulesetName.startsWith(`projects/${projectId}/rulesets/`)) {
    return { ok: false, message: `The Firestore rules release of ${projectId} names no ruleset.\n${deployHint}` };
  }

  const ruleset = await doFetch(`${API}/${rulesetName}`, { headers });
  if (!ruleset.ok) {
    return { ok: false, message: `Could not read ${rulesetName} (HTTP ${ruleset.status}).` };
  }
  const files = asRecord(asRecord(await ruleset.json()).source).files;
  const list = Array.isArray(files) ? files.map(asRecord) : [];
  if (list.length !== 1 || typeof list[0].content !== 'string') {
    return { ok: false, message: `${rulesetName} does not consist of exactly one rules file.\n${deployHint}` };
  }
  const result = compareRules(list[0].content, expected ?? readFileSync(RULES_FILE, 'utf8'));
  return result.ok
    ? { ok: true, message: `${result.message} (${rulesetName})` }
    : { ok: false, message: `${result.message}\n${deployHint}` };
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = pathToFileURL(path.resolve(entry)).href;
  const b = import.meta.url;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMain()) {
  const projectId = process.argv[2] ?? '';
  const result = await checkFirestoreRules({ projectId, token: (process.env.GOOGLE_OAUTH_ACCESS_TOKEN ?? '').trim() });
  if (result.ok) {
    console.log(`[firestore-rules] ${result.message}`);
  } else {
    console.error(`[firestore-rules] ${result.message}`);
    process.exitCode = 1;
  }
}
