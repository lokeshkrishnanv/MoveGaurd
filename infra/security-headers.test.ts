/**
 * Checks infra/security-headers.json (the single source of the static sites' security headers) and
 * the nginx templates generated from it. Run: npx vitest run --config infra/vitest.config.ts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  API_ORIGIN_PLACEHOLDER,
  APP_NAMES,
  CACHE,
  loadHeaderConfig,
  normalizeApiOrigin,
  parseCsp,
  renderCsp,
  resolveHeaders,
  routeFor,
  type AppName,
} from './headers.mjs';
import { TEMPLATE_VARIABLES, renderNginxTemplate, templatePath } from './render-nginx.mjs';

const config = loadHeaderConfig();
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
      expect(headers['Strict-Transport-Security']).toBeUndefined();
      const hsts = config.apps[app].httpsOnlyHeaders['Strict-Transport-Security'];
      expect(Number(/max-age=(\d+)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31_536_000);
    });
  }

  it('Permissions-Policy: camera and microphone for the app origin only, never geolocation', () => {
    expect(config.apps.landing.headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(config.apps.app.headers['Permissions-Policy']).toBe('camera=(self), microphone=(self), geolocation=()');
  });

  it('resolveHeaders adds HSTS only for HTTPS requests', () => {
    expect(resolveHeaders(config, 'app')['Strict-Transport-Security']).toBeUndefined();
    expect(resolveHeaders(config, 'app', { https: true })['Strict-Transport-Security']).toBe(
      config.apps.app.httpsOnlyHeaders['Strict-Transport-Security'],
    );
  });
});

describe('API origin substitution', () => {
  it('fills connect-src with the API origin', () => {
    const csp = renderCsp(config.apps.app.contentSecurityPolicy, { apiOrigin: 'https://api.example.com' });
    expect(csp).toContain(
      "connect-src 'self' https://api.example.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com;",
    );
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
          for (const [name, value] of Object.entries(spec.headers)) {
            expect(body, `${selector} ${name}`).toContain(`add_header ${name} "${value}" always;`);
          }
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
        expect(byselector.get('/')).toContain('try_files $uri /index.html;');
        expect(byselector.get('/')).toContain(`add_header Cache-Control "${CACHE.revalidate}";`);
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
    ['landing', '/', 'spa', CACHE.revalidate, true],
    ['landing', '/privacy', 'spa', CACHE.revalidate, true],
    ['landing', '/index.html', 'index', CACHE.revalidate, false],
    ['landing', '/assets/index-abc123.js', 'asset', CACHE.immutable, false],
    ['landing', '/.env', 'hidden', CACHE.none, false],
    ['landing', '/nested/.git/config', 'hidden', CACHE.none, false],
    ['landing', '/decoder.wasm', 'wasm', CACHE.revalidate, false],
    ['landing', '/models/x.task', 'spa', CACHE.revalidate, true],
    ['app', '/mediapipe/wasm/vision_wasm_internal.js', 'strict', CACHE.revalidate, false],
    ['app', '/mediapipe/wasm/vision_wasm_internal.wasm', 'wasm', CACHE.revalidate, false],
    ['app', '/models/pose_landmarker_full.task', 'strict', CACHE.revalidate, false],
    ['app', '/assess/session/123/processing', 'spa', CACHE.revalidate, true],
  ] as const)('%s %s -> %s', (app, pathname, kind, cacheControl, spaFallback) => {
    expect(routeFor(app, pathname)).toEqual({ kind, cacheControl, spaFallback });
  });
});
