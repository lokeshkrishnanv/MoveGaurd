/**
 * Every client reaches MoveGuard data only through the API: firestore.rules deny all client access
 * (rules-static.test.ts), no web app uses the Firestore SDK or may connect to Firestore, and the API
 * verifies every token with revocation checks, so revoking or disabling an account takes effect at once.
 *
 * Regression for the finding "client-read-rules-ignore-revocation-and-limits": direct reads under
 * Security Rules ignored token revocation and skipped the API's rate limits and access log.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const read = (...p: string[]): string => readFileSync(join(REPO, ...p), 'utf8');

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}

describe('client access to Firestore', () => {
  it('no web app imports the Firestore SDK or calls Firestore directly', () => {
    // Application source only (apps/*/src); build output bundles the Firebase SDK's component-name table.
    const files = readdirSync(join(REPO, 'apps'))
      .map((app) => join(REPO, 'apps', app, 'src'))
      .filter((dir) => statSync(dir, { throwIfNoEntry: false })?.isDirectory())
      .flatMap((dir) => sourceFiles(dir));
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) =>
      /firebase\/firestore|@firebase\/firestore|getFirestore\(|firestore\.googleapis\.com/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('the app Content-Security-Policy does not allow connections to Firestore', () => {
    expect(read('infra', 'security-headers.json')).not.toContain('firestore.googleapis.com');
    expect(read('apps', 'app', 'vercel.json')).not.toContain('firestore.googleapis.com');
  });

  it('the API, the only data path, rejects revoked, disabled and deleted accounts on every request', () => {
    const auth = read('services', 'api', 'app', 'auth.py');
    expect(auth).toContain('check_revoked=True');
    for (const error of ['auth.UserDisabledError', 'auth.UserNotFoundError', 'auth.InvalidIdTokenError']) {
      expect(auth).toContain(error);
    }
  });
});
