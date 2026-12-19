/**
 * scripts/serve-static.mjs must behave like production nginx: same headers (from
 * infra/security-headers.json), same cache rules, same 404/SPA routing. Runs a real server on an
 * ephemeral port against a temporary dist folder.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaticServer, isAllowedHost, normalizeRequestPath, parseArgs } from '../scripts/serve-static.mjs';
import { APP_NAMES, CACHE, loadHeaderConfig, resolveHeaders, type AppName } from './headers.mjs';

const config = loadHeaderConfig();
const API_ORIGIN = 'http://localhost:8000';
let dir = '';
const servers: Server[] = [];
const base: Record<AppName, string> = { landing: '', app: '' };
const extraDirs: string[] = [];

async function start(app: AppName, apiOrigin?: string, siteDir = dir): Promise<string> {
  const server = createStaticServer({ app, dir: siteDir, apiOrigin });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Sends the request target exactly as given (fetch would normalise "..", "%2e%2e" and "\"). */
function rawRequest(
  origin: string,
  target: string,
  method = 'GET',
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: target, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function expectSecurityHeaders(res: Response, app: AppName, https = false): void {
  const expected = resolveHeaders(config, app, { apiOrigin: app === 'app' ? API_ORIGIN : '', https });
  for (const [name, value] of Object.entries(expected)) expect(res.headers.get(name), name).toBe(value);
  if (!https) expect(res.headers.get('strict-transport-security')).toBeNull();
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'mg-serve-static-'));
  const write = (file: string, content: string | Buffer): void => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  };
  write('index.html', '<!doctype html><title>MoveGuard test shell</title>');
  write('privacy.html', '<!doctype html><title>MoveGuard privacy page</title>');
  write('theme-init.js', '/* theme */');
  write('og-image.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  write('assets/index-abc123.js', 'export {};');
  write('mediapipe/wasm/vision_wasm_internal.js', '/* loader */');
  write('mediapipe/wasm/vision_wasm_internal.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
  write('.env', 'SECRET=do-not-serve');
  write('.env.local', 'SECRET=short-name-bypass');
  write('.secret/data.json', '{"SECRET":"hidden-folder"}');
  base.landing = await start('landing');
  base.app = await start('app', API_ORIGIN);
});

afterAll(async () => {
  await Promise.all(
    servers.map(
      (s) =>
        new Promise<void>((resolve) => {
          s.close(() => resolve());
          s.closeAllConnections();
        }),
    ),
  );
  if (dir) rmSync(dir, { recursive: true, force: true });
  for (const extra of extraDirs) rmSync(extra, { recursive: true, force: true });
});

describe('serve-static: headers', () => {
  it('sends the landing header set, with no HSTS over plain HTTP', async () => {
    const res = await fetch(`${base.landing}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expectSecurityHeaders(res, 'landing');
    expect(res.headers.get('cache-control')).toBe(CACHE.revalidate);
  });

  it('sends the app header set with the API origin in connect-src', async () => {
    const res = await fetch(`${base.app}/`);
    expectSecurityHeaders(res, 'app');
    expect(res.headers.get('content-security-policy')).toContain(
      "connect-src 'self' http://localhost:8000 https://identitytoolkit.googleapis.com https://securetoken.googleapis.com;",
    );
    expect(res.headers.get('permissions-policy')).toBe('camera=(self), microphone=(self), geolocation=()');
  });

  it('without --api-origin (device-only build): connect-src is the own origin only, no Firebase Auth origins', async () => {
    const deviceOnly = await start('app');
    const res = await fetch(`${deviceOnly}/`);
    expect(res.headers.get('content-security-policy')).toBe(resolveHeaders(config, 'app')['Content-Security-Policy']);
    expect(res.headers.get('content-security-policy')).toContain("connect-src 'self';");
    expect(res.headers.get('content-security-policy')).not.toContain('googleapis');
  });

  it('sends Cross-Origin-Resource-Policy: same-origin, and cross-origin for the social preview image', async () => {
    for (const site of APP_NAMES) {
      for (const target of ['/', '/theme-init.js', '/assets/index-abc123.js', '/no/such/page']) {
        expect((await fetch(`${base[site]}${target}`)).headers.get('cross-origin-resource-policy'), `${site} ${target}`).toBe('same-origin');
      }
      const image = await fetch(`${base[site]}/og-image.png`);
      expect(image.status).toBe(200);
      expect(image.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    }
  });

  it('adds HSTS when the request arrived over HTTPS (X-Forwarded-Proto), like nginx on Cloud Run', async () => {
    const res = await fetch(`${base.app}/`, { headers: { 'X-Forwarded-Proto': 'https' } });
    expectSecurityHeaders(res, 'app', true);
  });

  it('keeps the security headers on error responses', async () => {
    const res = await fetch(`${base.landing}/assets/missing-file.js`);
    expect(res.status).toBe(404);
    expectSecurityHeaders(res, 'landing');
    // Never cache a 404 for a year.
    expect(res.headers.get('cache-control')).toBeNull();
  });
});

describe('serve-static: routing and caching', () => {
  it('answers client routes with the SPA shell, or a page of that name when the build has one', async () => {
    for (const route of ['/', '/terms', '/terms/']) {
      const res = await fetch(`${base.landing}${route}`);
      expect(res.status, route).toBe(200);
      expect(await res.text()).toContain('MoveGuard test shell');
      expect(res.headers.get('cache-control')).toBe(CACHE.revalidate);
    }
    const privacy = await fetch(`${base.landing}/privacy`);
    expect(privacy.status).toBe(200);
    expect(await privacy.text()).toContain('MoveGuard privacy page');
    for (const route of ['/dashboard', '/assess/squat', '/assess/squat/capture', '/results/abc', '/clinician/athletes/g1', '/routine/play']) {
      const res = await fetch(`${base.app}${route}`);
      expect(res.status, route).toBe(200);
      expect(await res.text()).toContain('MoveGuard test shell');
    }
  });

  it('answers unknown paths with a real 404 whose body is the SPA shell (the app renders its not-found page)', async () => {
    for (const [site, route] of [
      ['landing', '/no/such/page'],
      ['landing', '/dashboard'],
      ['app', '/this-does-not-exist'],
      ['app', '/results'],
      ['app', '/assess/squat/capture/extra'],
      ['app', '/voice/sarah/missing.mp3'],
      ['app', '/_vercel/insights/script.js'],
    ] as const) {
      const res = await fetch(`${base[site]}${route}`);
      expect(res.status, route).toBe(404);
      expect(res.headers.get('content-type'), route).toBe('text/html; charset=utf-8');
      expect(await res.text(), route).toContain('MoveGuard test shell');
      expectSecurityHeaders(res, site);
      // Error responses are never cached.
      expect(res.headers.get('cache-control'), route).toBeNull();
      expect(res.headers.get('etag'), route).toBeNull();
    }
    const head = await fetch(`${base.app}/this-does-not-exist`, { method: 'HEAD' });
    expect(head.status).toBe(404);
    expect(await head.text()).toBe('');
  });

  it("landing build with its own pages: /privacy and /terms get them, unknown paths get the build's 404.html", async () => {
    const landingDist = mkdtempSync(path.join(tmpdir(), 'mg-serve-static-landing-'));
    extraDirs.push(landingDist);
    for (const [file, title] of [
      ['index.html', 'MoveGuard home'],
      ['privacy.html', 'Privacy policy'],
      ['terms.html', 'Terms of use'],
      ['404.html', 'Page not found (noindex)'],
    ]) {
      writeFileSync(path.join(landingDist, file), `<!doctype html><title>${title}</title>`);
    }
    const origin = await start('landing', undefined, landingDist);
    const expectPage = async (target: string, status: number, title: string): Promise<void> => {
      const res = await fetch(`${origin}${target}`);
      expect(res.status, target).toBe(status);
      expect(await res.text(), target).toContain(title);
    };
    await expectPage('/', 200, 'MoveGuard home');
    await expectPage('/privacy', 200, 'Privacy policy');
    await expectPage('/terms', 200, 'Terms of use');
    await expectPage('/this-does-not-exist', 404, 'Page not found (noindex)');
    await expectPage('/privacy/extra', 404, 'Page not found (noindex)');
    // Missing build files stay plain 404s.
    const asset = await fetch(`${origin}/assets/missing.js`);
    expect(asset.status).toBe(404);
    expect(await asset.text()).toBe('Not found\n');
  });

  it('caches hashed assets for a year and other files with revalidation', async () => {
    const asset = await fetch(`${base.landing}/assets/index-abc123.js`);
    expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(asset.headers.get('cache-control')).toBe(CACHE.immutable);
    const theme = await fetch(`${base.landing}/theme-init.js`);
    expect(theme.headers.get('cache-control')).toBe(CACHE.revalidate);
  });

  it('serves WASM as application/wasm and 404s missing runtime files instead of returning HTML', async () => {
    const wasm = await fetch(`${base.app}/mediapipe/wasm/vision_wasm_internal.wasm`);
    expect(wasm.status).toBe(200);
    expect(wasm.headers.get('content-type')).toBe('application/wasm');
    expect(wasm.headers.get('cache-control')).toBe(CACHE.revalidate);
    expect((await fetch(`${base.app}/mediapipe/wasm/missing.js`)).status).toBe(404);
    expect((await fetch(`${base.app}/models/pose_landmarker_full.task`)).status).toBe(404);
    expect((await fetch(`${base.app}/missing.wasm`)).status).toBe(404);
    expect((await fetch(`${base.app}/assess/session/abc/processing`)).status).toBe(200);
  });

  it('never serves hidden files', async () => {
    const res = await fetch(`${base.landing}/.env`);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe(CACHE.none);
    expect(await res.text()).not.toContain('SECRET');
  });

  it.runIf(process.platform === 'win32')('never serves hidden files through Windows 8.3 short names', async () => {
    // .env.local is also reachable as ENV~1.LOC and .secret as SECRET~1 while 8.3 names are enabled.
    const shortNames = ['ENV~1.LOC', 'ENV~2.LOC', 'SECRET~1/data.json', 'SECRET~2/data.json'].filter((name) =>
      existsSync(path.join(dir, name)),
    );
    for (const target of ['/ENV~1.LOC', '/env~1.loc', '/SECRET~1/data.json', '/assets/../ENV~1.LOC', ...shortNames.map((n) => `/${n}`)]) {
      const res = await rawRequest(base.app, target);
      expect(res.status, target).toBe(404);
      expect(res.body, target).not.toContain('SECRET');
    }
  });

  it('never follows links to a hidden folder or out of the site root', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'mg-serve-static-outside-'));
    extraDirs.push(outside);
    writeFileSync(path.join(outside, 'secret.txt'), 'SECRET=outside-root');
    // Directory junctions need no extra privileges on Windows; symlinks are used elsewhere.
    const type = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(outside, path.join(dir, 'escape'), type);
    symlinkSync(path.join(dir, '.secret'), path.join(dir, 'visible'), type);
    for (const target of ['/escape/secret.txt', '/visible/data.json']) {
      const res = await fetch(`${base.landing}${target}`);
      expect(res.status, target).toBe(404);
      expect(res.headers.get('cache-control'), target).toBe(CACHE.none);
      expect(await res.text(), target).not.toContain('SECRET');
    }
  });

  it('answers only requests addressed to localhost, an IP address or the --host name (DNS rebinding)', async () => {
    const { port } = new URL(base.landing);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, 'LOCALHOST', '192.168.1.20:4190']) {
      expect((await rawRequest(base.landing, '/', 'GET', { Host: host })).status, host).toBe(200);
    }
    for (const host of [`attacker.example:${port}`, 'localhost.attacker.example', 'evil.example@127.0.0.1', '127.0.0.1.nip.io']) {
      const res = await rawRequest(base.landing, '/', 'GET', { Host: host });
      expect(res.status, host).toBe(403);
      expect(res.body).not.toContain('MoveGuard test shell');
    }
    expect(isAllowedHost(undefined)).toBe(true);
    expect(isAllowedHost('devbox.local:4190')).toBe(false);
    expect(isAllowedHost('devbox.local:4190', 'devbox.local')).toBe(true);
    expect(isAllowedHost('DevBox.Local', 'devbox.local')).toBe(true);
    expect(isAllowedHost('[fe80::1]:4190')).toBe(true);
    expect(isAllowedHost('')).toBe(false);
  });

  it('answers conditional requests with 304', async () => {
    const first = await fetch(`${base.landing}/theme-init.js`);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    const second = await fetch(`${base.landing}/theme-init.js`, { headers: { 'If-None-Match': etag as string } });
    expect(second.status).toBe(304);
    expectSecurityHeaders(second, 'landing');
  });

  it('serves HEAD without a body and rejects other methods', async () => {
    const head = await fetch(`${base.landing}/`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const post = await fetch(`${base.landing}/`, { method: 'POST', body: 'x' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
    expectSecurityHeaders(post, 'landing');
  });

  it('rejects path traversal and malformed paths', async () => {
    for (const target of ['/../index.html', '/%2e%2e/%2e%2e/etc/passwd', '/assets/..%5c..%5c.env', '/%E0%A4%A', '/a%00b']) {
      const res = await rawRequest(base.landing, target);
      expect(res.status, target).toBe(400);
      expect(res.body).not.toContain('SECRET');
    }
    // Dot segments that stay inside the root are resolved, as nginx does.
    expect((await rawRequest(base.landing, '/assets/../theme-init.js')).status).toBe(200);
  });
});

describe('serve-static: helpers and options', () => {
  it('normalises request paths like nginx', () => {
    expect(normalizeRequestPath('/')).toBe('/');
    expect(normalizeRequestPath('//a///b/./c/../d?x=1')).toBe('/a/b/d');
    expect(normalizeRequestPath('/assets/')).toBe('/assets/');
    expect(normalizeRequestPath('/%61ssets/x.js')).toBe('/assets/x.js');
    expect(normalizeRequestPath('/..')).toBeNull();
    expect(normalizeRequestPath('/a\\b')).toBeNull();
    expect(normalizeRequestPath('relative')).toBeNull();
  });

  it('parses the documented command line', () => {
    expect(parseArgs(['--app', 'app', '--dir', 'apps/app/dist', '--port', '4190', '--api-origin', API_ORIGIN])).toMatchObject({
      app: 'app',
      dir: 'apps/app/dist',
      port: 4190,
      host: '127.0.0.1',
      apiOrigin: API_ORIGIN,
    });
    expect(() => parseArgs(['--port', 'abc'])).toThrow(/--port/);
    expect(() => parseArgs(['--dir'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--unknown'])).toThrow(/Unknown option/);
  });

  it('refuses bad configuration', () => {
    expect(() => createStaticServer({ app: 'admin' as AppName, dir })).toThrow(/--app/);
    expect(() => createStaticServer({ app: 'landing', dir: path.join(dir, 'assets') })).toThrow(/index\.html/);
    expect(() => createStaticServer({ app: 'app', dir, apiOrigin: "http://x.example; script-src 'unsafe-eval'" })).toThrow(
      /Invalid API origin/,
    );
  });
});
