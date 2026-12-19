/**
 * scripts/deploy-vercel.mjs (Vercel production deployment). The script deploys only when it is executed
 * directly; importing it has no side effects, so these tests exercise its helpers and never contact Vercel,
 * GitHub or D:\MoveGuardData.
 *
 * Regression tests for deploy-git-publish-weak-secret-gate and deploy-git-publish-overbroad: the former --git
 * path ran `git add -A`, checked the staged diff for four known secret values only, then committed and pushed
 * the whole working tree to a public repository (creating it with `gh repo create --public` on a first run).
 * Deploying must never stage, commit, push or create repositories.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  MANUAL_COMMIT_REMINDER,
  PRODUCTION_URLS,
  REMOVED_GIT_FLAGS,
  RUNTIME_KEYS,
  SECRET_KEYS,
  distEmbedsUrl,
  entryScriptOf,
  CLOUD_BUILD_VARIABLES,
  envFingerprint,
  isDeviceOnlyBuild,
  parseDeployArgs,
  stageSite,
} from '../scripts/deploy-vercel.mjs';
import { renderVercelConfig } from './render-vercel.mjs';

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway folder with the given files (relative path -> content). */
function tempTree(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'mg-deploy-vercel-'));
  tempDirs.push(dir);
  for (const [relative, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
    writeFileSync(path.join(dir, relative), content);
  }
  return dir;
}

const script = readFileSync(fileURLToPath(new URL('../scripts/deploy-vercel.mjs', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
/** The script without block comments and whole-line comments (the header documents the removed options). */
const code = script.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('deploy-vercel: no git publishing', () => {
  it.each(REMOVED_GIT_FLAGS.map((flag) => [flag]))('refuses %s instead of committing and pushing', (flag) => {
    for (const argv of [[flag], ['--with-api', flag], [flag, '--fallback']]) {
      expect(() => parseDeployArgs(argv), argv.join(' ')).toThrow(/never stages, commits or pushes with git/);
    }
    expect(() => parseDeployArgs([flag])).toThrow(/commit and push your changes yourself/);
  });

  it('lists exactly the two removed options', () => {
    expect([...REMOVED_GIT_FLAGS]).toEqual(['--git', '--git-only']);
  });

  it('refuses unknown options instead of ignoring them', () => {
    for (const argv of [['--gti'], ['--with-api', '--push'], ['--prod'], ['deploy']]) {
      expect(() => parseDeployArgs(argv), argv.join(' ')).toThrow(/Unknown option/);
    }
  });

  it('accepts the supported options', () => {
    expect(parseDeployArgs([])).toEqual({ withApi: false, skipBuild: false, landingOnly: false, onlyIfNoMarker: false, fallback: false });
    expect(parseDeployArgs(['--with-api', '--skip-build'])).toMatchObject({ withApi: true, skipBuild: true, landingOnly: false });
    expect(parseDeployArgs(['--landing-only'])).toMatchObject({ landingOnly: true });
    expect(parseDeployArgs(['--only-if-no-marker', '--fallback'])).toMatchObject({ onlyIfNoMarker: true, fallback: true });
  });

  it('spawns only npm and npx, never git or gh', () => {
    const spawned = [...code.matchAll(/\brun\(\s*'([^']+)'/g)].map((m) => m[1]);
    expect(spawned.length).toBeGreaterThan(0);
    expect(new Set(spawned)).toEqual(new Set(['npm', 'npx']));
    // spawnSync is called in exactly one place: run().
    expect(code.match(/\bspawnSync\(/g)).toHaveLength(1);
    expect(code).toMatch(/spawnSync\(cmd, cmdArgs,/);
    for (const forbidden of [/['"`](git|gh)['"`]/, /'add',\s*'-A'/, /'commit'/, /'push'/, /'--public'/, /'repo',\s*'create'/, /\bexecSync\b|\bexecFileSync\b|\bspawn\(/]) {
      expect(code, String(forbidden)).not.toMatch(forbidden);
    }
  });

  it('fails closed when a command cannot be spawned or its output overflows', () => {
    expect(code).toContain('if (r.error) return { code: 1,');
  });

  it('ends every run with a reminder to commit manually', () => {
    expect(MANUAL_COMMIT_REMINDER).toMatch(/does not commit or push/);
    expect(MANUAL_COMMIT_REMINDER).toMatch(/commit and push them with git yourself/);
    // Printed after the normal run and after --landing-only.
    expect(code.match(/log\(MANUAL_COMMIT_REMINDER\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('deploy-vercel: production URLs (deploy-default-foreign-landing-url)', () => {
  it("builds with the projects' own production URLs", () => {
    expect(PRODUCTION_URLS).toEqual({ landing: 'https://moveguard-rho.vercel.app', app: 'https://moveguard-app.vercel.app' });
    expect(Object.isFrozen(PRODUCTION_URLS)).toBe(true);
  });

  it('names no other vercel.app hostname (moveguard.vercel.app belongs to someone else)', () => {
    const hosts = new Set([...script.matchAll(/https:\/\/([a-z0-9-]+)\.vercel\.app/g)].map((m) => m[1]));
    expect([...hosts].sort()).toEqual(['moveguard-app', 'moveguard-rho']);
    expect(script).not.toMatch(/moveguard\.vercel\.app/);
  });

  it('never takes build URLs from state.json, the CLI output or the environment', () => {
    const builds = [...code.matchAll(/\bbuild\(([^)]*)\)/g)].map((m) => m[1].trim());
    expect(builds.length).toBeGreaterThanOrEqual(2);
    for (const callArgs of builds) expect(callArgs, callArgs).toMatch(/,\s*urls$/);
    expect(code).toContain('const urls = { appUrl: PRODUCTION_URLS.app, landingUrl: PRODUCTION_URLS.landing };');
    expect(code).not.toMatch(/state\.(appUrl|landingUrl)|loadState\(\)\.(appUrl|landingUrl)/);
    expect(code).not.toMatch(/process\.env\.MOVEGUARD_/);
    // No second build with URLs learned from the deployment (the old "URLs changed, rebuilding" path).
    expect(code).not.toMatch(/rebuild/i);
  });

  it('writes state.json atomically', () => {
    expect(code).toContain('fs.writeFileSync(tmp, JSON.stringify(s, null, 2));\n  fs.renameSync(tmp, STATE_FILE);');
    expect(code).not.toMatch(/writeFileSync\(STATE_FILE/);
  });

  it('distEmbedsUrl: --skip-build only deploys bundles built for the production URLs', () => {
    const built = tempTree({
      'index.html': '<div id="root"></div>',
      'assets/index-abc.js': 'const a=1;',
      'assets/chunks/legal-def.js': `const LANDING="${PRODUCTION_URLS.landing}";`,
    });
    expect(distEmbedsUrl(built, PRODUCTION_URLS.landing)).toBe(true);
    expect(distEmbedsUrl(built, PRODUCTION_URLS.app)).toBe(false);
    const foreign = tempTree({ 'assets/index-abc.js': 'const LANDING="https://moveguard.vercel.app";' });
    expect(distEmbedsUrl(foreign, PRODUCTION_URLS.landing)).toBe(false);
    const local = tempTree({ 'assets/index-abc.js': 'const LANDING="http://localhost:5173";' });
    expect(distEmbedsUrl(local, PRODUCTION_URLS.landing)).toBe(false);
    expect(distEmbedsUrl(tempTree({ 'index.html': '' }), PRODUCTION_URLS.landing)).toBe(false);
  });

  it('entryScriptOf: finds the content-hashed entry script that identifies a build', () => {
    const html =
      '<!doctype html><html><head><script src="/theme-init.js"></script>' +
      '<script type="module" crossorigin src="/assets/index-Bx12_cD.js"></script>' +
      '<link rel="stylesheet" crossorigin href="/assets/index-9f8e.css"></head><body><div id="root"></div></body></html>';
    expect(entryScriptOf(html)).toBe('/assets/index-Bx12_cD.js');
    expect(entryScriptOf('<script src="/theme-init.js"></script>')).toBeNull();
  });
});

describe('deploy-vercel: server-side environment (adaption-platform-key-overexposed)', () => {
  it('never syncs the Adaption platform key; the inference key is synced as a secret', () => {
    expect(RUNTIME_KEYS).not.toContain('ADAPTION_API_KEY');
    expect(SECRET_KEYS).not.toContain('ADAPTION_API_KEY');
    expect(SECRET_KEYS).toContain('ADAPTION_INFERENCE_KEY');
    for (const key of SECRET_KEYS) expect(RUNTIME_KEYS).toContain(key);
    expect([...SECRET_KEYS].sort()).toEqual(['ADAPTION_INFERENCE_KEY', 'COACH_SIGNING_SECRET', 'ELEVENLABS_API_KEY', 'GEMINI_API_KEY']);
  });

  it('syncs only listed keys, each value on standard input', () => {
    expect(code).toMatch(/for \(const k of RUNTIME_KEYS\) \{\n\s+if \(!secrets\[k\]\) continue;/);
    expect(code).toMatch(/'env', 'add', k, [^\n]*\{ cwd: DEPLOY, input: secrets\[k\] \}/);
  });

  it('fingerprints the synced values with a digest instead of recording any part of them', () => {
    const env = {
      GEMINI_API_KEY: 'AIzaFakeGeminiKeyForTheFingerprintTest0001',
      COACH_SIGNING_SECRET: 'fake-signing-secret-0123456789abcdef',
      GEMINI_MODEL: 'gemini-test-model',
      ADAPTION_API_KEY: 'fake-adaption-platform-key-not-synced',
    };
    const fp = envFingerprint(env);
    // Only a SHA-256 digest: no lengths and no characters of any value (the old format was KEY:length:last4;).
    expect(fp).toMatch(/^sha256:[0-9a-f]{64}$/);
    const expected = createHash('sha256');
    for (const key of RUNTIME_KEYS) {
      const value = (env as Record<string, string>)[key];
      if (value) expected.update(`${key}\0${value}\0`);
    }
    expect(fp).toBe(`sha256:${expected.digest('hex')}`);
    expect(envFingerprint({ ...env, GEMINI_MODEL: 'gemini-other-model' })).not.toBe(fp);
    // Keys that are never synced do not affect it.
    expect(envFingerprint({ ...env, ADAPTION_API_KEY: 'another-unsynced-value' })).toBe(fp);
    expect(code).not.toMatch(/slice\(-4\)/);
  });
});

/** Every file below dir, as forward-slash relative paths. */
function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}

describe('deploy-vercel: staging (gap p16-404, hidden files)', () => {
  const shell = '<!doctype html><title>MoveGuard</title><div id="root"></div><script type="module" src="/assets/index-abc.js"></script>';

  it('stages the build without dotfiles, with a 404.html copy of the shell and the generated vercel.json', () => {
    const dist = tempTree({
      'index.html': shell,
      'assets/index-abc.js': 'export {};',
      'favicon.svg': '<svg/>',
      '.env.local': 'SECRET=never-upload',
      '.vercel/project.json': '{}',
      'nested/.git/config': '[core]',
    });
    const dir = path.join(tempTree({}), 'moveguard');
    stageSite({ app: 'landing', distDir: dist, dir });
    expect(listFiles(dir).sort()).toEqual(['404.html', 'assets/index-abc.js', 'favicon.svg', 'index.html', 'vercel.json']);
    expect(readFileSync(path.join(dir, '404.html'), 'utf8')).toBe(shell);
    const staged = JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8'));
    expect(staged).toEqual(renderVercelConfig('landing', { pages: ['404.html', 'index.html'] }));
    expect(staged.functions).toBeUndefined();
  });

  it('keeps a 404.html and pre-rendered pages that the build ships', () => {
    const dist = tempTree({ 'index.html': shell, '404.html': '<title>Not found</title>', 'privacy.html': '<title>Privacy</title>' });
    const dir = path.join(tempTree({}), 'moveguard');
    stageSite({ app: 'landing', distDir: dist, dir });
    expect(readFileSync(path.join(dir, '404.html'), 'utf8')).toBe('<title>Not found</title>');
    const staged = JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8'));
    expect(staged.rewrites).toEqual([
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/index.html' },
    ]);
  });

  it('app with --with-api: functions without tests, the functions config, and the project link kept', () => {
    const dist = tempTree({ 'index.html': shell, 'models/pose_landmarker_lite.task': 'x' });
    const api = tempTree({
      'coach.ts': 'export default {};',
      '_lib/env.ts': 'export {};',
      'coach.test.ts': 'test',
      '__tests__/x.ts': 'test',
      '.env': 'SECRET=never-upload',
    });
    const root = tempTree({});
    const dir = path.join(root, 'moveguard-app');
    mkdirSync(path.join(dir, '.vercel'), { recursive: true });
    writeFileSync(path.join(dir, '.vercel', 'project.json'), '{"projectId":"prj_test"}');
    stageSite({ app: 'app', distDir: dist, dir, apiDir: api });
    expect(readFileSync(path.join(dir, '.vercel', 'project.json'), 'utf8')).toContain('prj_test');
    expect(existsSync(path.join(root, '.moveguard-app-vercel-link'))).toBe(false);
    const files = listFiles(dir).filter((f) => !f.startsWith('.vercel/'));
    expect(files.sort()).toEqual(['404.html', 'api/_lib/env.ts', 'api/coach.ts', 'index.html', 'models/pose_landmarker_lite.task', 'package.json', 'vercel.json']);
    const staged = JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8'));
    expect(staged).toEqual(renderVercelConfig('app', { withApi: true, pages: ['404.html', 'index.html'] }));
    // Without --with-api: no functions, no api folder.
    stageSite({ app: 'app', distDir: dist, dir });
    expect(existsSync(path.join(dir, 'api'))).toBe(false);
    expect(JSON.parse(readFileSync(path.join(dir, 'vercel.json'), 'utf8')).functions).toBeUndefined();
    expect(readFileSync(path.join(dir, '.vercel', 'project.json'), 'utf8')).toContain('prj_test');
  });

  it('refuses to deploy while apps/app/vercel.json differs from the generated configuration', () => {
    expect(code).toContain('if (!options.landingOnly && !renderAppConfig({ check: true }).upToDate) {');
  });
});

describe('deploy-vercel: device-only app build (csp-defence-in-depth)', () => {
  // As Vite embeds import.meta.env in the bundle (minified, template literals).
  const env = (extra: string): string => `W1={BASE_URL:\`/\`,DEV:!1,MODE:\`production\`,PROD:!0,SSR:!1,VITE_ENABLE_LOCAL_DEVICE_MODE:\`true\`${extra}}`;

  it('accepts a bundle without cloud settings', () => {
    expect(isDeviceOnlyBuild(tempTree({ 'assets/index-abc.js': env('') }))).toBe(true);
    // Empty values (what the deploy build sets) are fine.
    expect(isDeviceOnlyBuild(tempTree({ 'assets/index-abc.js': env(',VITE_API_BASE_URL:``,VITE_FIREBASE_API_KEY:""') }))).toBe(true);
  });

  it.each(CLOUD_BUILD_VARIABLES.map((name) => [name]))('refuses a bundle that embeds %s', (name) => {
    expect(isDeviceOnlyBuild(tempTree({ 'assets/index-abc.js': env(`,${name}:\`value-from-a-root-env-file\``) }))).toBe(false);
    expect(isDeviceOnlyBuild(tempTree({ 'assets/chunks/x.js': `const e={${name}:"value"}` }))).toBe(false);
  });

  it('refuses a folder without a build', () => {
    expect(isDeviceOnlyBuild(tempTree({ 'index.html': '' }))).toBe(false);
  });

  it('builds with every cloud setting forced empty and checks the result before deploying', () => {
    expect(code).toContain("for (const k of CLOUD_BUILD_VARIABLES) env[k] = '';");
    expect(code).toContain("VITE_ENABLE_LOCAL_DEVICE_MODE: 'true',");
    expect(code).toMatch(/if \(sites\.includes\('app'\) && !isDeviceOnlyBuild\(/);
  });
});

describe('deploy-vercel: Vercel Web Analytics', () => {
  it('turns Web Analytics on for Vercel builds only (other hosts have no /_vercel/insights script)', () => {
    expect(code).toContain("VITE_VERCEL_ANALYTICS: 'true',");
    // Both sites are built by the same build() function.
    expect(code.match(/\bfunction build\(/g)).toHaveLength(1);
    expect(code).toContain('if (!build(`@moveguard/${app}`, urls)) process.exit(2);');
  });
});

describe('deploy-vercel: failure handling', () => {
  it('uses the documented exit codes (2 setup, 3 app deploy, 4 landing deploy, 5 live check)', () => {
    const exits = [...code.matchAll(/process\.exit\((\d|ok\w* \? 0 : \d)\)/g)].map((m) => m[1]);
    expect(new Set(exits)).toEqual(new Set(['2', '3', '4', 'okL ? 0 : 5', '0', '5']));
    expect(code).toContain('if (!deploy(appDir, urls.appUrl)) process.exit(3);');
    expect(code).toContain('if (!deploy(landingDir, urls.landingUrl)) process.exit(4);');
    expect(code).toContain('if (!deploy(dir, urls.landingUrl)) process.exit(4);');
    expect(code).toContain('if (!ok) process.exit(5);');
  });

  it('records the env fingerprint only after the functions were redeployed with the new values', () => {
    expect(code).toContain('if (deploy(appDir, urls.appUrl)) saveState({ ...loadState(), envFingerprint: fp });');
    expect(code.match(/envFingerprint: fp/g)).toHaveLength(1);
  });
});
