/**
 * Checks infra/security-headers.json (the single source of the static sites' security headers) and
 * the nginx templates generated from it. Run: npx vitest run --config infra/vitest.config.ts
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  API_ORIGIN_PLACEHOLDER,
  APP_NAMES,
  CACHE,
  CLIENT_ROUTES,
  CORP_HEADER,
  HEADERS_FILE,
  clientRoutesRegexSource,
  isClientRoute,
  loadHeaderConfig,
  normalizeApiOrigin,
  parseCsp,
  renderCsp,
  resolveHeaders,
  routeFor,
  routePatternSource,
  type AppName,
} from './headers.mjs';
import { TEMPLATE_VARIABLES, renderNginxTemplate, templatePath } from './render-nginx.mjs';

const config = loadHeaderConfig();
const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});
const readText = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const template = (app: AppName): string => readText(templatePath(app));
const dockerfile = (app: AppName): string => readText(fileURLToPath(new URL(`./${app}.Dockerfile`, import.meta.url)));

/** Generated location blocks: `    location <selector> {` ... `    }`. */
function locationBlocks(source: string): { selector: string; body: string }[] {
  return [...source.matchAll(/^ {4}location (.+) \{\n([\s\S]*?)^ {4}\}$/gm)].map((m) => ({ selector: m[1], body: m[2] }));
}

const KNOWN_DIRECTIVES = new Set([
  'default-src',
  'script-src',
  'style-src',
  'img-src',
  'font-src',
  'connect-src',
  'media-src',
  'worker-src',
  'object-src',
  'base-uri',
  'form-action',
  'frame-ancestors',
  'upgrade-insecure-requests',
]);

describe('Content-Security-Policy', () => {
  for (const app of APP_NAMES) {
    describe(app, () => {
      const csp = parseCsp(config.apps[app].contentSecurityPolicy);
      const sources = [...csp.values()].flat();

      it('uses known directives only (parseCsp also rejects duplicates)', () => {
        for (const name of csp.keys()) expect(KNOWN_DIRECTIVES.has(name), name).toBe(true);
      });

      it("blocks plugins and framing: object-src 'none', frame-ancestors 'none'", () => {
        expect(csp.get('object-src')).toEqual(["'none'"]);
        expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
      });

      it("never allows 'unsafe-eval' ('wasm-unsafe-eval' is a different keyword)", () => {
        expect(sources).not.toContain("'unsafe-eval'");
        expect(config.apps[app].contentSecurityPolicy).not.toMatch(/(^|[\s;])'unsafe-eval'/);
      });

      it('allows no inline, data: or remote scripts', () => {
        for (const source of csp.get('script-src') ?? []) expect(["'self'", "'wasm-unsafe-eval'"]).toContain(source);
      });

      it("defaults to 'self', locks base-uri and form-action, and upgrades insecure requests", () => {
        expect(csp.get('default-src')).toEqual(["'self'"]);
        expect(csp.get('base-uri')).toEqual(["'self'"]);
        expect(csp.get('form-action')).toEqual(["'self'"]);
        expect(csp.get('upgrade-insecure-requests')).toEqual([]);
      });

      it("allows 'unsafe-inline' for styles only (documented trade-off in docs/DEPLOYMENT.md)", () => {
        for (const [name, list] of csp) {
          if (name !== 'style-src') expect(list, name).not.toContain("'unsafe-inline'");
        }
        expect(csp.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
      });

      it('has no wildcard or scheme-wide sources; data:/blob: only where needed', () => {
        for (const [name, list] of csp) {
          for (const source of list) {
            expect(['*', 'http:', 'https:', 'ws:', 'wss:'], `${name} ${source}`).not.toContain(source);
            expect(source.includes('*'), `${name} ${source}`).toBe(false);
            if (source === 'data:') expect(name).toBe('img-src');
            if (source === 'blob:') expect(['img-src', 'media-src', 'worker-src']).toContain(name);
          }
        }
      });

      it('loads fonts, images and workers from its own origin', () => {
        expect(csp.get('font-src')).toEqual(["'self'"]);
        expect(csp.get('img-src')).toEqual(["'self'", 'data:', 'blob:']);
        expect(csp.get('worker-src')).toEqual(["'self'", 'blob:']);
      });
    });
  }

  it("allows 'wasm-unsafe-eval' only for the app (MediaPipe), never for the landing site", () => {
    expect(parseCsp(config.apps.app.contentSecurityPolicy).get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(parseCsp(config.apps.landing.contentSecurityPolicy).get('script-src')).toEqual(["'self'"]);
  });

  it('app connect-src: own origin, the API origin and the Firebase Auth REST endpoints only', () => {
    expect(parseCsp(config.apps.app.contentSecurityPolicy).get('connect-src')).toEqual([
      "'self'",
      API_ORIGIN_PLACEHOLDER,
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
    ]);
    expect(parseCsp(config.apps.app.contentSecurityPolicy).get('media-src')).toEqual(["'self'", 'blob:']);
  });

  it("landing connect-src is 'self' only and has no API placeholder", () => {
    expect(parseCsp(config.apps.landing.contentSecurityPolicy).get('connect-src')).toEqual(["'self'"]);
    expect(config.apps.landing.contentSecurityPolicy).not.toContain('${');
  });
});

describe('other security headers', () => {
  for (const app of APP_NAMES) {
    it(`${app}: nosniff, referrer policy, framing, COOP and HTTPS-only HSTS`, () => {
      const headers = config.apps[app].headers;
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
      expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
      expect(headers['X-Frame-Options']).toBe('DENY');
      expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
      // Other sites cannot embed the static files (vercel-static-acao-wildcard), except crossOriginResourcePaths.
      expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
      expect(headers['Strict-Transport-Security']).toBeUndefined();
      const hsts = config.apps[app].httpsOnlyHeaders['Strict-Transport-Security'];
      expect(Number(/max-age=(\d+)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31_536_000);
    });
  }

  it('Permissions-Policy: camera and microphone for the app origin only, never geolocation', () => {
    expect(config.apps.landing.headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(config.apps.app.headers['Permissions-Policy']).toBe('camera=(self), microphone=(self), geolocation=()');
  });

  it.each(APP_NAMES.map((app) => [app]))('%s: Cross-Origin-Resource-Policy is cross-origin only for the social preview image', (app) => {
    expect(config.apps[app].crossOriginResourcePaths).toEqual(['/og-image.png']);
    expect(resolveHeaders(config, app, { pathname: '/og-image.png' })[CORP_HEADER]).toBe('cross-origin');
    for (const pathname of ['/', '/favicon.svg', '/site.webmanifest', '/assets/index.js', '/og-image.png.bak', '/x/og-image.png', '']) {
      expect(resolveHeaders(config, app, { pathname })[CORP_HEADER], pathname).toBe('same-origin');
    }
  });

  it('resolveHeaders adds HSTS only for HTTPS requests', () => {
    expect(resolveHeaders(config, 'app')['Strict-Transport-Security']).toBeUndefined();
    expect(resolveHeaders(config, 'app', { https: true })['Strict-Transport-Security']).toBe(
      config.apps.app.httpsOnlyHeaders['Strict-Transport-Security'],
    );
  });
});

describe('security-headers.json validation', () => {
  const withApp = (patch: Record<string, unknown>): string => {
    const raw = JSON.parse(readFileSync(HEADERS_FILE, 'utf8'));
    Object.assign(raw.apps.app, patch);
    const dir = mkdtempSync(path.join(tmpdir(), 'mg-headers-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'security-headers.json');
    writeFileSync(file, JSON.stringify(raw));
    return file;
  };

  it('accepts the committed file', () => {
    expect(() => loadHeaderConfig()).not.toThrow();
  });

  it.each([
    [{ cloudOnlySources: 'https://identitytoolkit.googleapis.com' }, /expected an array/],
    [{ cloudOnlySources: ['https://not-in-the-policy.example'] }, /not in the CSP/],
    [{ cloudOnlySources: ["'self'"] }, /not an https origin/],
    [{ crossOriginResourcePaths: ['/assets/x.js'] }, /top-level file/],
    [{ crossOriginResourcePaths: ['og-image.png'] }, /top-level file/],
  ])('rejects %j', (patch, error) => {
    expect(() => loadHeaderConfig(withApp(patch))).toThrow(error);
  });
});

describe('API origin substitution', () => {
  it('fills connect-src with the API origin', () => {
    const csp = renderCsp(config.apps.app.contentSecurityPolicy, { apiOrigin: 'https://api.example.com' });
    expect(csp).toContain(
      "connect-src 'self' https://api.example.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com;",
    );
  });

  it('device-only (no API origin): no API origin and none of the cloud-only Firebase Auth origins', () => {
    expect(config.apps.app.cloudOnlySources).toEqual(['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com']);
    const csp = resolveHeaders(config, 'app')['Content-Security-Policy'];
    expect(parseCsp(csp).get('connect-src')).toEqual(["'self'"]);
    expect(csp).not.toMatch(/googleapis|\$\{/);
    expect(csp).not.toMatch(/ {2}|; ;|;;/);
    // Everything else is unchanged.
    const cloud = parseCsp(resolveHeaders(config, 'app', { apiOrigin: 'https://api.example.com' })['Content-Security-Policy']);
    expect(cloud.get('connect-src')).toEqual(["'self'", 'https://api.example.com', ...(config.apps.app.cloudOnlySources ?? [])]);
    for (const [name, sources] of parseCsp(csp)) if (name !== 'connect-src') expect(sources, name).toEqual(cloud.get(name));
  });

  it('renderCsp keeps a policy without placeholders or cloud-only sources byte for byte', () => {
    const landing = config.apps.landing.contentSecurityPolicy;
    expect(renderCsp(landing)).toBe(landing);
    expect(resolveHeaders(config, 'landing')['Content-Security-Policy']).toBe(landing);
  });

  it('removes the placeholder cleanly when the app has no API', () => {
    const csp = renderCsp(config.apps.app.contentSecurityPolicy, { apiOrigin: '' });
    expect(csp).toContain("connect-src 'self' https://identitytoolkit.googleapis.com");
    expect(csp).not.toContain('${');
    expect(csp).not.toMatch(/ {2}/);
  });

  it('canonicalises valid origins', () => {
    expect(normalizeApiOrigin('http://localhost:8000')).toBe('http://localhost:8000');
    expect(normalizeApiOrigin(' HTTPS://API.Example.com/ ')).toBe('https://api.example.com');
    expect(normalizeApiOrigin('https://api.example.com:443')).toBe('https://api.example.com');
    expect(normalizeApiOrigin(undefined)).toBe('');
  });

  it.each([
    'https://api.example.com/v1',
    'https://api.example.com; script-src *',
    "https://api.example.com 'unsafe-eval'",
    'https://api.example.com https://evil.example',
    'javascript:alert(1)',
    'ftp://api.example.com',
    'https://user:secret@api.example.com',
    'https://api.example.com?x=1',
    '*',
    "'self'",
  ])('rejects %s', (value) => {
    expect(() => normalizeApiOrigin(value)).toThrow(/Invalid API origin/);
  });
});

describe('nginx templates', () => {
  for (const app of APP_NAMES) {
    describe(app, () => {
      const source = template(app);
      const spec = config.apps[app];
      const blocks = locationBlocks(source);

      it('are up to date with security-headers.json (regenerate: node infra/render-nginx.mjs)', () => {
        expect(source).toBe(renderNginxTemplate(app, config));
      });

      it('repeat the exact CSP string and every header in every location block', () => {
        expect(blocks.length).toBeGreaterThanOrEqual(5);
        for (const { selector, body } of blocks) {
          expect(body, selector).toContain(`add_header Content-Security-Policy "${spec.contentSecurityPolicy}" always;`);
          const exact = selector.startsWith('= ') ? selector.slice(2) : '';
          const embeddable = (spec.crossOriginResourcePaths ?? []).includes(exact);
          const expected = { ...spec.headers, ...(embeddable ? { [CORP_HEADER]: 'cross-origin' } : {}) };
          for (const [name, value] of Object.entries(expected)) {
            expect(body, `${selector} ${name}`).toContain(`add_header ${name} "${value}" always;`);
          }
          expect(body.match(/add_header Cross-Origin-Resource-Policy /g), selector).toHaveLength(1);
          expect(body, selector).toMatch(/add_header Strict-Transport-Security \$mg_https_strict_transport_security always;/);
          expect(body.match(/add_header Cache-Control /g), selector).toHaveLength(1);
        }
      });

      it('send HSTS only when Cloud Run reports HTTPS', () => {
        const hsts = spec.httpsOnlyHeaders['Strict-Transport-Security'];
        expect(source).toContain(
          `map $http_x_forwarded_proto $mg_https_strict_transport_security {\n    default "";\n    https "${hsts}";\n}`,
        );
      });

      it('serve the SPA with the right cache rules, 404s and MIME types', () => {
        const byselector = new Map(blocks.map((b) => [b.selector, b.body]));
        expect(source).toContain('listen ${PORT};');
        // Client routes get the shell (or a pre-rendered page) with 200; anything else is a real 404 whose body
        // is the shell, so the SPA still renders its not-found page.
        const routes = byselector.get(`~ "${clientRoutesRegexSource(app)}"`);
        expect(routes).toContain('try_files $uri $uri.html /index.html;');
        expect(routes).toContain(`add_header Cache-Control "${CACHE.revalidate}";`);
        expect(byselector.get('/')).toContain('try_files $uri =404;');
        expect(byselector.get('/')).toContain('error_page 404 /404.html;');
        // The build's own 404.html (the landing build writes a noindex page), otherwise the shell; status stays 404.
        expect(byselector.get('= /404.html')).toContain('try_files $uri /index.html;');
        // No catch-all to the shell: the only shell fallback is the body of the 404 page.
        expect(source.match(/try_files \$uri \/index\.html;/g)).toHaveLength(1);
        expect(byselector.get('/')).toContain(`add_header Cache-Control "${CACHE.revalidate}";`);
        // error_page is set only for unknown paths: missing assets, models and WASM stay plain 404s.
        expect(source.match(/^ +error_page /gm)).toHaveLength(1);
        expect(byselector.get('= /index.html')).toContain(`add_header Cache-Control "${CACHE.revalidate}";`);
        expect(byselector.get('^~ /assets/')).toContain('try_files $uri =404;');
        expect(byselector.get('^~ /assets/')).toContain(`add_header Cache-Control "${CACHE.immutable}";`);
        expect(byselector.get('~* \\.wasm$')).toContain('default_type application/wasm;');
        expect(byselector.get('~ /\\.')).toContain('return 404;');
        expect(byselector.get('~ /\\.')).toContain(`add_header Cache-Control "${CACHE.none}" always;`);
        expect(source).toContain('gzip on;');
        expect(source).toContain('gzip_static on;');
        expect(source).toContain('server_tokens off;');
        if (app === 'app') {
          expect(byselector.get('/mediapipe/')).toContain('try_files $uri =404;');
          expect(byselector.get('/models/')).toContain('try_files $uri =404;');
        } else {
          expect(byselector.has('/mediapipe/')).toBe(false);
        }
        // The social preview image may be embedded by other sites.
        expect(byselector.get('= /og-image.png')).toContain('try_files $uri =404;');
        expect(byselector.get('= /og-image.png')).toContain('add_header Cross-Origin-Resource-Policy "cross-origin" always;');
      });

      it('use only the envsubst variables that the Dockerfile allows', () => {
        const used = [...new Set([...source.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]))].sort();
        expect(used).toEqual([...TEMPLATE_VARIABLES[app]].sort());
        const filter = /NGINX_ENVSUBST_FILTER="([^"]+)"/.exec(dockerfile(app))?.[1];
        expect(filter).toBeDefined();
        const pattern = new RegExp(filter as string);
        for (const name of used) expect(pattern.test(name), name).toBe(true);
        for (const other of ['HOME', 'PATH', 'HOSTNAME', 'NGINX_VERSION']) expect(pattern.test(other), other).toBe(false);
      });

      it('are installed as the default server by the Dockerfile', () => {
        expect(dockerfile(app)).toContain(`COPY infra/nginx/${app}.conf.template /etc/nginx/templates/default.conf.template`);
      });
    });
  }
});

describe('routeFor mirrors the nginx locations', () => {
  it.each([
    ['landing', '/', 'spa', CACHE.revalidate],
    ['landing', '/privacy', 'spa', CACHE.revalidate],
    ['landing', '/terms/', 'spa', CACHE.revalidate],
    ['landing', '/index.html', 'index', CACHE.revalidate],
    ['landing', '/assets/index-abc123.js', 'asset', CACHE.immutable],
    ['landing', '/.env', 'hidden', CACHE.none],
    ['landing', '/nested/.git/config', 'hidden', CACHE.none],
    ['landing', '/decoder.wasm', 'wasm', CACHE.revalidate],
    ['landing', '/models/x.task', 'other', CACHE.revalidate],
    ['landing', '/robots.txt', 'other', CACHE.revalidate],
    ['landing', '/privacy/extra', 'other', CACHE.revalidate],
    ['landing', '/dashboard', 'other', CACHE.revalidate],
    ['app', '/mediapipe/wasm/vision_wasm_internal.js', 'strict', CACHE.revalidate],
    ['app', '/mediapipe/wasm/vision_wasm_internal.wasm', 'wasm', CACHE.revalidate],
    ['app', '/models/pose_landmarker_full.task', 'strict', CACHE.revalidate],
    ['app', '/assess/session/123/processing', 'spa', CACHE.revalidate],
    ['app', '/results/a1b2', 'spa', CACHE.revalidate],
    ['app', '/clinician/athletes/grant-1', 'spa', CACHE.revalidate],
    ['app', '/voice/sarah/countdown.mp3', 'other', CACHE.revalidate],
    ['app', '/results', 'other', CACHE.revalidate],
    ['app', '/privacy', 'other', CACHE.revalidate],
    ['app', '/this-does-not-exist', 'other', CACHE.revalidate],
  ] as const)('%s %s -> %s', (app, pathname, kind, cacheControl) => {
    expect(routeFor(app, pathname)).toEqual({ kind, cacheControl, spaFallback: kind === 'spa', notFoundShell: kind === 'other' });
  });
});

/** Route paths declared in an App.tsx: `<Route index ...>` is "/", relative paths are made absolute. */
function declaredRoutes(appTsx: string): string[] {
  const paths = [...appTsx.matchAll(/<Route\b[^>]*\bpath="([^"]+)"/g)].map((m) => m[1]);
  if (/<Route\s+index\b/.test(appTsx)) paths.push('/');
  return paths.map((p) => (p.startsWith('/') ? p : `/${p}`));
}

describe('client routes', () => {
  const appTsx = (app: AppName): string => readText(fileURLToPath(new URL(`../apps/${app}/src/App.tsx`, import.meta.url)));

  it.each(APP_NAMES.map((app) => [app]))('%s: CLIENT_ROUTES lists exactly the routes declared in App.tsx', (app) => {
    // "*" is the not-found page. /dev/simulate exists only in builds with VITE_DEV_TOOLS=true (QA); production
    // answers it with a 404 whose shell still renders it in such a build.
    const declared = declaredRoutes(appTsx(app)).filter((p) => p !== '/*' && p !== '/dev/simulate');
    expect([...CLIENT_ROUTES[app]].sort()).toEqual([...new Set(declared)].sort());
  });

  it('route patterns become one-segment regular expressions', () => {
    expect(routePatternSource('/')).toBe('/');
    expect(routePatternSource('/assess/:type/capture')).toBe('/assess/[^/]+/capture');
    expect(() => routePatternSource('/a b')).toThrow(/Unsupported/);
    expect(() => routePatternSource('/a/*')).toThrow(/Unsupported/);
    expect(clientRoutesRegexSource('landing')).toBe('^(?:/|/privacy|/terms)/?$');
  });

  it('matches client routes only, including dynamic segments', () => {
    for (const p of ['/', '/privacy', '/terms', '/privacy/']) expect(isClientRoute('landing', p), p).toBe(true);
    for (const p of ['/privacy.html', '/privacyx', '/terms/x', '/assess']) expect(isClientRoute('landing', p), p).toBe(false);
    for (const p of ['/dashboard', '/assess/squat', '/assess/squat/capture', '/assess/session/s-1/processing', '/exercises/glute-bridge']) {
      expect(isClientRoute('app', p), p).toBe(true);
    }
    for (const p of ['/assess/squat/capture/x', '/results', '/results/a/b', '/clinician/athletes', '/dev/simulate', '/api/coach', '/_vercel/insights/script.js']) {
      expect(isClientRoute('app', p), p).toBe(false);
    }
  });
});
