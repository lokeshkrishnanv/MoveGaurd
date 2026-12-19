/**
 * The deploy preflight that keeps the API from going live on a database whose Firestore rules are not
 * the repository's deny-all rules (for example console test mode). Regression for the finding
 * "rules-deployment-not-enforced": deploy.sh/deploy.ps1 used to print only a reminder.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkFirestoreRules, compareRules, normalizeRules, RULES_FILE } from './check-firestore-rules.mjs';

const REPO_RULES = readFileSync(RULES_FILE, 'utf8');
const PROJECT = 'moveguard-prod';
const RULESET = `projects/${PROJECT}/rulesets/0b1c2d3e-aaaa-bbbb-cccc-000000000001`;
const TEST_MODE = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.time < timestamp.date(2027, 1, 18);
    }
  }
}`;

interface Call {
  url: string;
  headers: Record<string, string>;
}

function fakeRulesApi(responses: Record<string, { status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    const hit = responses[url] ?? { status: 404 };
    return { status: hit.status, ok: hit.status >= 200 && hit.status < 300, json: async () => hit.body };
  };
  return { fetch, calls };
}

const releaseUrl = `https://firebaserules.googleapis.com/v1/projects/${PROJECT}/releases/cloud.firestore`;
const rulesetUrl = `https://firebaserules.googleapis.com/v1/${RULESET}`;

function liveRules(content: string) {
  return fakeRulesApi({
    [releaseUrl]: { status: 200, body: { name: `projects/${PROJECT}/releases/cloud.firestore`, rulesetName: RULESET } },
    [rulesetUrl]: { status: 200, body: { name: RULESET, source: { files: [{ name: 'firestore.rules', content }] } } },
  });
}

describe('check-firestore-rules.mjs', () => {
  it('passes when the live ruleset is the repository file (line endings and trailing spaces aside)', async () => {
    const api = liveRules(REPO_RULES.replace(/\n/g, '  \r\n'));
    const result = await checkFirestoreRules({ projectId: PROJECT, token: 'tok', fetch: api.fetch });
    expect(result).toEqual({ ok: true, message: `The live Firestore rules match firebase/firestore.rules. (${RULESET})` });
    expect(api.calls.map((c) => c.url)).toEqual([releaseUrl, rulesetUrl]);
    for (const call of api.calls) expect(call.headers).toEqual({ Authorization: 'Bearer tok', 'x-goog-user-project': PROJECT });
  });

  it('fails on console test-mode rules and shows the first difference and the deploy command', async () => {
    const result = await checkFirestoreRules({ projectId: PROJECT, token: 'tok', fetch: liveRules(TEST_MODE).fetch });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('differ from firebase/firestore.rules');
    expect(result.message).toContain(`firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project ${PROJECT}`);
  });

  it('fails when no rules were ever released, or the release cannot be read', async () => {
    const none = await checkFirestoreRules({ projectId: PROJECT, token: 'tok', fetch: fakeRulesApi({}).fetch });
    expect(none.ok).toBe(false);
    expect(none.message).toContain(`No Firestore rules are released in ${PROJECT}`);
    expect(none.message).toContain('production mode (deny all)');
    const denied = await checkFirestoreRules({
      projectId: PROJECT,
      token: 'tok',
      fetch: fakeRulesApi({ [releaseUrl]: { status: 403 } }).fetch,
    });
    expect(denied.ok).toBe(false);
    expect(denied.message).toContain('HTTP 403');
  });

  it('fails without a token or with a malformed project id, before any request', async () => {
    const api = fakeRulesApi({});
    expect((await checkFirestoreRules({ projectId: PROJECT, token: '', fetch: api.fetch })).ok).toBe(false);
    expect((await checkFirestoreRules({ projectId: '../x', token: 'tok', fetch: api.fetch })).ok).toBe(false);
    expect(api.calls).toEqual([]);
  });

  it('compares meaningfully: any changed rule line is a difference', () => {
    expect(compareRules(REPO_RULES, REPO_RULES).ok).toBe(true);
    expect(compareRules(REPO_RULES.replace('if false', 'if true'), REPO_RULES).ok).toBe(false);
    expect(normalizeRules('a  \r\nb\r\n\r\n')).toBe('a\nb');
  });
});
