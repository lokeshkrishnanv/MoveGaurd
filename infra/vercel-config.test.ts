/**
 * The Vercel configuration (infra/render-vercel.mjs) must enforce the same policy as nginx and serve-static:
 * the headers of infra/security-headers.json, the cache rules of routeFor(), real 404s for unknown paths and the
 * SPA shell for client routes only. Regression tests for vercel-app-headers-untested-drift (apps/app/vercel.json
 * was maintained by hand and differed from the policy) and gap p16-404 (every unknown URL answered 200).
 *
 * Vercel matching is simulated: a static file wins; otherwise the first matching rewrite applies; otherwise the
 * response is 404 with /404.html. Every header rule whose source matches the path adds its headers.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_NAMES, CACHE, CLIENT_ROUTES, loadHeaderConfig, resolveHeaders, routeFor, type AppName } from './headers.mjs';
import { APP_VERCEL_JSON, FUNCTIONS, renderAppVercelJson, renderVercelConfig } from './render-vercel.mjs';

const config = loadHeaderConfig();

/** Vercel `source` (path-to-regexp subset used here: `:name` segments and regex groups) as an anchored RegExp. */
function sourceRegex(source: string): RegExp {
  return new RegExp(`^${source.replace(/:[A-Za-z]+/g, '[^/]+')}$`);
}

type Rule = { source: string; headers: { key: string; value: string }[] };

/** Header values Vercel would send for a path, failing if two matching rules set the same header. */
function headersAt(rules: Rule[], pathname: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!sourceRegex(rule.source).test(pathname)) continue;
    for (const { key, value } of rule.headers) {
      expect(out[key], `${pathname}: ${key} is set by more than one rule`).toBeUndefined();
      out[key] = value;
    }
  }
  return out;
}

/** Paths that exist as files in a typical deployment of each site. */
const FILES: Record<AppName, string[]> = {
  landing: ['/index.html', '/404.html', '/favicon.svg', '/theme-init.js', '/robots.txt', '/og-image.png', '/assets/index-abc.js'],
  app: [
    '/index.html',
    '/404.html',
    '/favicon.svg',
    '/theme-init.js',
    '/assets/index-abc.js',
    '/assets/OnboardingPage-def.js',
    '/models/pose_landmarker_full.task',
    '/mediapipe/wasm/vision_wasm_internal.js',
    '/mediapipe/wasm/vision_wasm_internal.wasm',
    '/voice/manifest.json',
    '/voice/sarah/countdown.mp3',
  ],
};

/** Paths that are not files: client routes and unknown or missing paths. */
const NOT_FILES: Record<AppName, string[]> = {
  landing: ['/privacy', '/terms', '/this-does-not-exist', '/dashboard', '/privacy/extra', '/assets/missing.js', '/_vercel/unknown'],
  app: [
    '/welcome',
    '/consent',
    '/dashboard',
    '/assess/squat',
    '/assess/squat/capture',
    '/assess/session/s-1/processing',
    '/results/a1',
    '/exercises/glute-bridge',
    '/clinician/athletes/g-1',
    '/routine/play',
    '/passport/report',
    '/this-does-not-exist',
    '/results',
    '/assess/squat/capture/extra',
    '/privacy',
    '/dev/simulate',
    '/models/missing.task',
    '/mediapipe/wasm/missing.js',
    '/voice/sarah/missing.mp3',
    '/assets/missing.js',
  ],
};

describe('generated Vercel configuration', () => {
  it('apps/app/vercel.json is up to date (regenerate: node infra/render-vercel.mjs)', () => {
    expect(readFileSync(APP_VERCEL_JSON, 'utf8').replace(/\r\n/g, '\n')).toBe(renderAppVercelJson(config));
  });

  for (const app of APP_NAMES) {
    describe(app, () => {
      const vercel = renderVercelConfig(app, {}, config);

      it('sends exactly the security headers of infra/security-headers.json on every path (HTTPS, device-only)', () => {
        for (const pathname of [...FILES[app], ...NOT_FILES[app], '/', '/api/coach', '/og-image.png']) {
          const expected = resolveHeaders(config, app, { apiOrigin: '', https: true, pathname });
          const { 'Cache-Control': _cache, ...sent } = headersAt(vercel.headers, pathname);
          expect(sent, pathname).toEqual(expected);
        }
      });

      it('uses the device-only CSP: no API origin, no Firebase Auth origins, no placeholder', () => {
        const csp = headersAt(vercel.headers, '/')['Content-Security-Policy'];
        expect(csp).toBe(resolveHeaders(config, app)['Content-Security-Policy']);
        expect(csp).not.toMatch(/googleapis|\$\{|data: blob: https|connect-src 'self' data:/);
        expect(csp).toContain("connect-src 'self';");
        if (app === 'app') expect(csp).toContain("media-src 'self' blob:;");
      });

      it('limits every file to this origin (Cross-Origin-Resource-Policy), except the social preview image', () => {
        for (const pathname of [...FILES[app], ...NOT_FILES[app], '/', '/og-image.png']) {
          const expected = pathname === '/og-image.png' ? 'cross-origin' : 'same-origin';
          expect(headersAt(vercel.headers, pathname)['Cross-Origin-Resource-Policy'], pathname).toBe(expected);
        }
      });

      it('applies the cache rules of routeFor() to every deployed file', () => {
        for (const pathname of FILES[app]) {
          expect(headersAt(vercel.headers, pathname)['Cache-Control'], pathname).toBe(routeFor(app, pathname).cacheControl);
        }
        // Not content-hashed, so never cached without revalidation (was 7 days for models and the WASM runtime).
        for (const pathname of FILES[app].filter((p) => !p.startsWith('/assets/'))) {
          expect(headersAt(vercel.headers, pathname)['Cache-Control'], pathname).toBe(CACHE.revalidate);
        }
      });

      it("leaves Vercel's own /_vercel/ routes (Web Analytics) to Vercel", () => {
        expect(headersAt(vercel.headers, '/_vercel/insights/script.js')['Cache-Control']).toBeUndefined();
        expect(vercel.rewrites.some((r) => sourceRegex(r.source).test('/_vercel/insights/script.js'))).toBe(false);
      });

      it('rewrites the client routes only: no catch-all, so unknown paths get 404.html with status 404', () => {
        expect(vercel.rewrites.map((r) => r.source)).toEqual(CLIENT_ROUTES[app].filter((r) => r !== '/'));
        for (const rewrite of vercel.rewrites) {
          expect(rewrite.destination).toBe('/index.html');
          expect(rewrite.source).not.toMatch(/\(|\*|\?/);
        }
        for (const pathname of NOT_FILES[app]) {
          const rewritten = vercel.rewrites.some((r) => sourceRegex(r.source).test(pathname));
          const route = routeFor(app, pathname);
          expect(rewritten, pathname).toBe(route.spaFallback);
        }
        expect(vercel.cleanUrls).toBe(false);
        expect(vercel.trailingSlash).toBe(false);
      });
    });
  }

  it('app: functions only with --with-api; their responses are never cached', () => {
    expect(renderVercelConfig('app', {}, config).functions).toBeUndefined();
    expect(renderVercelConfig('app', { withApi: true }, config).functions).toEqual(FUNCTIONS);
    expect(renderVercelConfig('landing', { withApi: true }, config).functions).toBeUndefined();
    const app = renderVercelConfig('app', { withApi: true }, config);
    expect(headersAt(app.headers, '/api/coach')['Cache-Control']).toBe('no-store');
    expect(app.rewrites.some((r) => sourceRegex(r.source).test('/api/coach'))).toBe(false);
  });

  it('landing: a pre-rendered page replaces the shell for its route', () => {
    const landing = renderVercelConfig('landing', { pages: ['index.html', '404.html', 'privacy.html'] }, config);
    expect(landing.rewrites).toEqual([
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/index.html' },
    ]);
  });
});
