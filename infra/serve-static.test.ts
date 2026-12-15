/**
 * scripts/serve-static.mjs must behave like production nginx: same headers (from
 * infra/security-headers.json), same cache rules, same 404/SPA routing. Runs a real server on an
 * ephemeral port against a temporary dist folder.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaticServer, normalizeRequestPath, parseArgs } from '../scripts/serve-static.mjs';
import { CACHE, loadHeaderConfig, resolveHeaders, type AppName } from './headers.mjs';

const config = loadHeaderConfig();
const API_ORIGIN = 'http://localhost:8000';
let dir = '';
const servers: Server[] = [];
const base: Record<AppName, string> = { landing: '', app: '' };

async function start(app: AppName, apiOrigin?: string): Promise<string> {
  const server = createStaticServer({ app, dir, apiOrigin });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Sends the request target exactly as given (fetch would normalise "..", "%2e%2e" and "\"). */
function rawRequest(origin: string, target: string, method = 'GET'): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: target, method }, (res) => {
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
  write('theme-init.js', '/* theme */');
  write('assets/index-abc123.js', 'export {};');
  write('mediapipe/wasm/vision_wasm_internal.js', '/* loader */');
  write('mediapipe/wasm/vision_wasm_internal.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
  write('.env', 'SECRET=do-not-serve');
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
  it('answers client routes with the SPA shell', async () => {
    for (const route of ['/privacy', '/terms', '/no/such/page']) {
      const res = await fetch(`${base.landing}${route}`);
      expect(res.status, route).toBe(200);
      expect(await res.text()).toContain('MoveGuard test shell');
      expect(res.headers.get('cache-control')).toBe(CACHE.revalidate);
    }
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
