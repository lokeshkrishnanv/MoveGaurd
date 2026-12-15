#!/usr/bin/env node
/**
 * MoveGuard deployment to Vercel (two projects: "moveguard" = landing, "moveguard-app" = app + serverless functions).
 *
 *   node scripts/deploy-vercel.mjs [--with-api] [--git] [--skip-build] [--only-if-no-marker] [--fallback]
 *
 *  - Builds both apps in device-only (local) mode with MOVEGUARD_APP_URL / MOVEGUARD_LANDING_URL set.
 *    A failed build aborts the run, so the previous production deployment stays live.
 *  - Stages each site in D:\MoveGuardData\deploy\stage\<project>\ (folder name = Vercel project name) with a
 *    vercel.json (SPA rewrites + security headers from infra/security-headers.json); --with-api adds apps/app/api.
 *  - Secrets are read from D:\MoveGuardData\secrets\moveguard.env and passed only as runtime env (--env); they are
 *    never printed or written anywhere else.
 *  - --git: commits the repository (after checking that no secret value appears in the staged changes) and pushes
 *    to github.com/lokeshkrishnanv/moveguard (created public on first run).
 *  - --only-if-no-marker / --fallback: unattended mode for the scheduled safety task; exits early when the
 *    orchestrator already delivered (FINAL_DONE) or is active (fresh HEARTBEAT).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = 'D:\\MoveGuardData';
const DEPLOY = path.join(DATA, 'deploy');
const STAGE = path.join(DEPLOY, 'stage');
const STATE_FILE = path.join(DEPLOY, 'state.json');
const LOG_FILE = path.join(DEPLOY, 'deploy.log');
const SECRETS_FILE = path.join(DATA, 'secrets', 'moveguard.env');
const VERCEL = ['--yes', 'vercel@69.2.0'];
const SECRET_KEYS = ['GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'ADAPTION_API_KEY', 'COACH_SIGNING_SECRET'];
const RUNTIME_KEYS = [...SECRET_KEYS, 'GEMINI_MODEL', 'ELEVENLABS_MODEL_ID', 'ELEVENLABS_VOICES', 'ELEVENLABS_DAILY_CHAR_CAP', 'ADAPTION_INFERENCE_URL', 'ADAPTION_MODEL_ID'];

const args = new Set(process.argv.slice(2));
fs.mkdirSync(DEPLOY, { recursive: true });

const secretValues = [];
function log(msg) {
  let line = `[${new Date().toISOString()}] ${msg}`;
  for (const v of secretValues) if (v && v.length > 6) line = line.split(v).join('***');
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n');
}

function readEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (v) out[k] = v;
  }
  return out;
}

function run(cmd, cmdArgs, { cwd = ROOT, env = process.env, input } = {}) {
  const shell = process.platform === 'win32' && !['git', 'gh'].includes(cmd);
  const r = spawnSync(cmd, cmdArgs, { cwd, env, input, encoding: 'utf8', shell, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { appUrl: 'https://moveguard-app.vercel.app', landingUrl: 'https://moveguard.vercel.app' };
  }
}
function saveState(s) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

// ── Unattended guards ──
if (args.has('--only-if-no-marker') || args.has('--fallback')) {
  if (fs.existsSync(path.join(DEPLOY, 'FINAL_DONE'))) {
    log('fallback: FINAL_DONE marker present, orchestrator already delivered; exiting');
    process.exit(0);
  }
  const hb = path.join(DEPLOY, 'HEARTBEAT');
  if (fs.existsSync(hb) && Date.now() - fs.statSync(hb).mtimeMs < 30 * 60 * 1000) {
    log('fallback: orchestrator heartbeat is fresh (< 30 min); exiting');
    process.exit(0);
  }
  if (fs.existsSync(path.join(DEPLOY, 'FALLBACK_DONE'))) {
    log('fallback: an earlier fallback run already succeeded; exiting');
    process.exit(0);
  }
}

const secrets = readEnvFile(SECRETS_FILE);
for (const k of SECRET_KEYS) if (secrets[k]) secretValues.push(secrets[k]);

function headersFor(app) {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'infra', 'security-headers.json'), 'utf8')).apps[app];
  let csp = cfg.contentSecurityPolicy.replace('${API_ORIGIN} ', '').replace('${API_ORIGIN}', '');
  if (app === 'app') csp = csp.replace("media-src 'self' blob:", "media-src 'self' blob: data:");
  const list = [{ key: 'Content-Security-Policy', value: csp }];
  for (const [key, value] of Object.entries({ ...cfg.headers, ...cfg.httpsOnlyHeaders })) list.push({ key, value });
  return list;
}

function vercelJson(app) {
  const exclusions = app === 'app' ? 'api/|assets/|models/|mediapipe/|voice/' : 'assets/';
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    trailingSlash: false,
    rewrites: [{ source: `/((?!${exclusions}).*\\.[a-z0-9]+$)`, destination: '/$1' }, { source: `/((?!${exclusions}).*)`, destination: '/index.html' }],
    headers: [
      { source: '/(.*)', headers: headersFor(app) },
      { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      ...(app === 'app'
        ? [
            { source: '/models/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
            { source: '/mediapipe/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
            { source: '/voice/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
          ]
        : []),
    ],
    ...(app === 'app' && args.has('--with-api') ? { functions: { 'api/**/*.ts': { maxDuration: 30 } } } : {}),
  };
}

function build(workspace, urls) {
  const env = { ...process.env, MOVEGUARD_APP_URL: urls.appUrl, MOVEGUARD_LANDING_URL: urls.landingUrl, VITE_ENABLE_LOCAL_DEVICE_MODE: 'true' };
  for (const k of Object.keys(env)) if (/^VITE_(FIREBASE_|API_BASE_URL)/.test(k)) delete env[k];
  const r = run('npm', ['run', 'build', '-w', workspace], { env });
  if (r.code !== 0) {
    log(`build FAILED for ${workspace}:\n${r.out.slice(-3000)}`);
    return false;
  }
  log(`build ok: ${workspace}`);
  return true;
}

function copyDir(src, dest, filter = () => true) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (!filter(s, e)) continue;
    if (e.isDirectory()) copyDir(s, d, filter);
    else fs.copyFileSync(s, d);
  }
}

function stage(app) {
  const project = app === 'app' ? 'moveguard-app' : 'moveguard';
  const dir = path.join(STAGE, project);
  const link = path.join(dir, '.vercel');
  const keep = path.join(STAGE, `.${project}-vercel-link`);
  if (fs.existsSync(link)) { fs.rmSync(keep, { recursive: true, force: true }); fs.renameSync(link, keep); }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(keep)) fs.renameSync(keep, link);
  copyDir(path.join(ROOT, 'apps', app === 'app' ? 'app' : 'landing', 'dist'), dir);
  if (app === 'app' && args.has('--with-api') && fs.existsSync(path.join(ROOT, 'apps', 'app', 'api'))) {
    copyDir(path.join(ROOT, 'apps', 'app', 'api'), path.join(dir, 'api'), (s) => !/\.test\.(t|j)s$/.test(s) && !s.includes('__tests__'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: project, private: true, type: 'module', engines: { node: '22.x' } }, null, 2));
  }
  const custom = path.join(ROOT, 'apps', app === 'app' ? 'app' : 'landing', 'vercel.json');
  const cfg = fs.existsSync(custom) ? JSON.parse(fs.readFileSync(custom, 'utf8')) : vercelJson(app);
  if (!(app === 'app' && args.has('--with-api') && fs.existsSync(path.join(dir, 'api')))) delete cfg.functions;
  fs.writeFileSync(path.join(dir, 'vercel.json'), JSON.stringify(cfg, null, 2));
  return dir;
}

/** Project env vars via stdin (never on the command line); returns a fingerprint of the synced values. */
function syncEnv(project) {
  let fingerprint = '';
  for (const k of RUNTIME_KEYS) {
    if (!secrets[k]) continue;
    const kind = SECRET_KEYS.includes(k) ? '--sensitive' : '--no-sensitive';
    const r = run('npx', [...VERCEL, 'env', 'add', k, '-e', 'production', '--force', kind, '--yes', '-p', project], { cwd: DEPLOY, input: secrets[k] });
    log(`env ${project}: ${k} -> exit ${r.code}`);
    if (r.code !== 0) log(r.out.slice(-600));
    fingerprint += `${k}:${secrets[k].length}:${secrets[k].slice(-4)};`;
  }
  return fingerprint;
}

function deploy(dir) {
  const r = run('npx', [...VERCEL, 'deploy', dir, '--prod'], { cwd: DEPLOY });
  const urls = [...new Set((r.out.match(/https:\/\/[a-z0-9-]+\.vercel\.app/g) || []))];
  if (r.code !== 0 || urls.length === 0) {
    log(`deploy FAILED for ${path.basename(dir)} (exit ${r.code}):\n${r.out.slice(-2500)}`);
    return null;
  }
  const alias = urls.sort((a, b) => a.length - b.length)[0];
  log(`deployed ${path.basename(dir)} -> ${alias} (all urls: ${urls.join(', ')})`);
  return alias;
}

async function check(url, mustContain) {
  try {
    const res = await fetch(url, { redirect: 'follow' });
    const text = await res.text();
    const ok = res.ok && text.includes(mustContain);
    log(`check ${url}: HTTP ${res.status} ${ok ? 'OK' : 'UNEXPECTED CONTENT'}`);
    return ok;
  } catch (e) {
    log(`check ${url}: ${e.message}`);
    return false;
  }
}

function gitPublish() {
  const g = (a) => run('git', a);
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    g(['init', '-b', 'main']);
    log('git: initialised repository');
  }
  g(['add', '-A']);
  const staged = g(['diff', '--cached', '--name-only']).out;
  const diff = g(['diff', '--cached']).out;
  for (const v of secretValues) {
    if (v && v.length > 6 && (diff.includes(v) || staged.includes(v))) {
      log('git: ABORT, a secret value appears in the staged changes');
      g(['reset']);
      return false;
    }
  }
  const msg = `MoveGuard ${args.has('--fallback') ? 'automatic safety deployment' : 'submission build'}\n\nLanding page and device-only app with Gemini coach, ElevenLabs voice and an Adaption-trained model.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  const msgFile = path.join(DEPLOY, 'commit-msg.txt');
  fs.writeFileSync(msgFile, msg);
  const c = g(['commit', '-F', msgFile]);
  if (c.code !== 0 && !/nothing to commit/.test(c.out)) {
    log(`git: commit failed:\n${c.out.slice(-1500)}`);
    return false;
  }
  const remote = g(['remote', 'get-url', 'origin']);
  if (remote.code !== 0) {
    const cr = run('gh', ['repo', 'create', 'lokeshkrishnanv/moveguard', '--public', '--source', '.', '--remote', 'origin', '--push', '--description', 'MoveGuard: camera-based movement screening (landing site, device-only web app, FastAPI service).']);
    log(`git: gh repo create exit ${cr.code}: ${cr.out.trim().slice(-400)}`);
    return cr.code === 0;
  }
  const p = g(['push', '-u', 'origin', 'main']);
  log(`git: push exit ${p.code}: ${p.out.trim().slice(-300)}`);
  return p.code === 0;
}

// ── Main ──
if (args.has('--git-only')) {
  const okGit = gitPublish();
  log(`git-only: ${okGit ? 'ok' : 'FAILED'}`);
  process.exit(okGit ? 0 : 7);
}
const state = loadState();
if (args.has('--landing-only')) {
  if (!args.has('--skip-build') && !build('@moveguard/landing', state)) process.exit(2);
  const u = deploy(stage('landing'));
  const okL = u ? await check(u, 'id="root"') : false;
  log(`landing-only: ${u ?? 'deploy failed'} check=${okL ? 'ok' : 'FAILED'}`);
  process.exit(okL ? 0 : 4);
}
log(`start (args: ${[...args].join(' ') || 'none'}); target app=${state.appUrl} landing=${state.landingUrl}`);
if (!args.has('--skip-build')) {
  if (!build('@moveguard/app', state) || !build('@moveguard/landing', state)) process.exit(2);
}
let appUrl = deploy(stage('app'));
if (!appUrl) process.exit(3);
if (args.has('--with-api')) {
  const fp = syncEnv('moveguard-app');
  if (fp !== state.envFingerprint) {
    state.envFingerprint = fp;
    saveState(state);
    log('env changed: redeploying app so the functions see it');
    appUrl = deploy(stage('app')) ?? appUrl;
  }
}
const landingUrl = deploy(stage('landing'));
if (!landingUrl) process.exit(4);
let rebuilt = false;
if (appUrl !== state.appUrl || landingUrl !== state.landingUrl) {
  // URLs differ from what the builds embedded: rebuild with the real URLs and redeploy both once.
  log(`URLs changed (app ${state.appUrl} -> ${appUrl}, landing ${state.landingUrl} -> ${landingUrl}); rebuilding with real URLs`);
  const real = { appUrl, landingUrl };
  saveState({ ...loadState(), ...real });
  if (!build('@moveguard/app', real) || !build('@moveguard/landing', real)) process.exit(5);
  if (!deploy(stage('app')) || !deploy(stage('landing'))) process.exit(6);
  rebuilt = true;
}
const ok = (await check(appUrl, 'id="root"')) & (await check(landingUrl, 'id="root"'));
saveState({ ...loadState(), appUrl, landingUrl, lastDeployAt: new Date().toISOString(), lastCheckOk: Boolean(ok), rebuilt });
let gitOk = true;
if (args.has('--git')) gitOk = gitPublish();
if (args.has('--fallback') && ok && gitOk) fs.writeFileSync(path.join(DEPLOY, 'FALLBACK_DONE'), new Date().toISOString());
log(`done: app=${appUrl} landing=${landingUrl} checks=${ok ? 'ok' : 'FAILED'} git=${args.has('--git') ? (gitOk ? 'ok' : 'FAILED') : 'skipped'}`);
