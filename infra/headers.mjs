// @ts-check
/**
 * Shared, dependency-free helpers for infra/security-headers.json.
 *
 * Used by infra/render-nginx.mjs (nginx templates), infra/render-vercel.mjs (Vercel configuration),
 * scripts/serve-static.mjs (local production preview) and infra/*.test.ts, so every consumer derives
 * the headers, cache rules and 404/SPA routing in exactly the same way.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @typedef {'landing' | 'app'} AppName */

/**
 * @typedef {object} AppHeaderSpec
 * @property {string} contentSecurityPolicy CSP template; the app's may contain ${API_ORIGIN}
 * @property {readonly string[]} [cloudOnlySources] CSP sources needed only in cloud mode; removed from the
 *   policy when there is no API origin (device-only builds never contact them)
 * @property {Record<string, string>} headers sent on every response
 * @property {Record<string, string>} httpsOnlyHeaders sent only when the request arrived over HTTPS
 * @property {readonly string[]} [crossOriginResourcePaths] files other sites may embed (exact paths), sent
 *   with Cross-Origin-Resource-Policy: cross-origin
 */

/** Header that crossOriginResourcePaths relax. */
export const CORP_HEADER = 'Cross-Origin-Resource-Policy';

/**
 * @typedef {object} HeaderConfig
 * @property {Record<string, string>} placeholders
 * @property {Record<AppName, AppHeaderSpec>} apps
 */

/**
 * @typedef {'index' | 'asset' | 'hidden' | 'wasm' | 'strict' | 'spa' | 'other'} RouteKind
 * @typedef {object} Route
 * @property {RouteKind} kind
 * @property {string} cacheControl Cache-Control for successful (2xx/304) responses. Error responses
 *   carry none, except 'hidden' routes, which only ever answer 404 and send this value on it.
 * @property {boolean} spaFallback true for client routes: a missing file is answered with the SPA shell
 *   (/index.html, or <path>.html when the build has a page of that name) and status 200
 * @property {boolean} notFoundShell true when a missing file is answered with status 404 and the build's own
 *   /404.html (or else the SPA shell) as the body, so the app still renders its not-found page while crawlers,
 *   link checkers and monitors see a 404
 */

export const HEADERS_FILE = fileURLToPath(new URL('./security-headers.json', import.meta.url));

/** @type {readonly AppName[]} */
export const APP_NAMES = Object.freeze(/** @type {AppName[]} */ (['landing', 'app']));

/** Placeholder replaced by the API origin (envsubst in the container, --api-origin locally). */
export const API_ORIGIN_PLACEHOLDER = '${API_ORIGIN}';

/** Cache-Control values shared by nginx and serve-static. */
export const CACHE = Object.freeze({
  /** Content-hashed build output under /assets/ never changes. */
  immutable: 'public, max-age=31536000, immutable',
  /** Everything else (index.html, theme-init.js, WASM, models): may be cached, revalidated every time. */
  revalidate: 'no-cache',
  /** Responses for hidden paths. */
  none: 'no-store',
});

/**
 * Prefixes (besides /assets/) whose missing files return 404 instead of the SPA shell, so a missing
 * pose model or WASM runtime fails loudly instead of being answered with HTML.
 * @type {Readonly<Record<AppName, readonly string[]>>}
 */
export const STRICT_PREFIXES = Object.freeze({
  landing: Object.freeze([]),
  app: Object.freeze(['/mediapipe/', '/models/']),
});

/**
 * Client-side routes of each single-page app, as declared in apps/landing/src/App.tsx and apps/app/src/App.tsx
 * (infra/security-headers.test.ts keeps the lists in step). Only these paths get the SPA shell (or a page of
 * their own, such as the landing build's privacy.html) with status 200; every other path that is not a file is a
 * 404 whose body is the build's 404.html or the shell, so the app renders its not-found page. `:name` stands for
 * one path segment. Used by nginx, serve-static and the Vercel configuration.
 * @type {Readonly<Record<AppName, readonly string[]>>}
 */
export const CLIENT_ROUTES = Object.freeze({
  landing: Object.freeze(['/', '/privacy', '/terms']),
  app: Object.freeze([
    '/',
    '/welcome',
    '/sign-in',
    '/sign-up',
    '/reset-password',
    '/onboarding',
    '/consent',
    '/settings',
    '/dashboard',
    '/assess',
    '/assess/recover',
    '/assess/:type',
    '/assess/:type/capture',
    '/assess/session/:clientSessionId/processing',
    '/results/:assessmentId',
    '/routine',
    '/routine/play',
    '/exercises',
    '/exercises/:exerciseId',
    '/progress',
    '/passport',
    '/passport/report',
    '/shared',
    '/clinician',
    '/clinician/athletes/:grantId',
    '/clinician/athletes/:grantId/assessments/:assessmentId',
  ]),
});

const ROUTE_LITERAL = /^\/(?:[a-z0-9-]+|:[A-Za-z]+)(?:\/(?:[a-z0-9-]+|:[A-Za-z]+))*$/;

/**
 * Regular expression source (no anchors) for one client route: literal segments as-is, `:name` as one segment.
 * Route patterns contain only lower-case letters, digits, hyphens and parameters, so nothing needs escaping
 * and the result is valid in JavaScript, PCRE (nginx) and path-to-regexp groups (Vercel).
 * @param {string} route
 * @returns {string}
 */
export function routePatternSource(route) {
  if (route === '/') return '/';
  if (!ROUTE_LITERAL.test(route)) throw new Error(`Unsupported client route "${route}"`);
  return route.replace(/:[A-Za-z]+/g, '[^/]+');
}

/**
 * Anchored source matching any client route of the app, with an optional trailing slash.
 * @param {AppName} app
 * @returns {string}
 */
export function clientRoutesRegexSource(app) {
  return `^(?:${CLIENT_ROUTES[app].map(routePatternSource).join('|')})/?$`;
}

/** @type {Map<AppName, RegExp>} */
const clientRouteRegexes = new Map();

/**
 * @param {AppName} app
 * @param {string} pathname decoded, normalised path starting with '/'
 * @returns {boolean}
 */
export function isClientRoute(app, pathname) {
  let regex = clientRouteRegexes.get(app);
  if (!regex) {
    regex = new RegExp(clientRoutesRegexSource(app));
    clientRouteRegexes.set(app, regex);
  }
  return regex.test(pathname);
}

/**
 * @param {unknown} value
 * @returns {value is AppName}
 */
export function isAppName(value) {
  return typeof value === 'string' && /** @type {readonly string[]} */ (APP_NAMES).includes(value);
}

const HEADER_NAME = /^[A-Za-z0-9-]+$/;

/**
 * Header values end up inside double-quoted nginx strings, so they must not contain characters that
 * would end the string, start an nginx variable or split the header.
 * @param {string} where
 * @param {unknown} value
 * @param {boolean} allowPlaceholder
 */
function assertSafeValue(where, value, allowPlaceholder) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${where}: expected a non-empty string`);
  const rest = allowPlaceholder ? value.split(API_ORIGIN_PLACEHOLDER).join('') : value;
  if (/["\\$\r\n]/.test(rest)) throw new Error(`${where}: value must not contain ", \\, $ or line breaks`);
}

/**
 * Reads and validates infra/security-headers.json.
 * @param {string} [file]
 * @returns {HeaderConfig}
 */
export function loadHeaderConfig(file = HEADERS_FILE) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!raw || typeof raw !== 'object' || !raw.apps || typeof raw.apps !== 'object') {
    throw new Error(`${file}: missing "apps"`);
  }
  for (const app of APP_NAMES) {
    const spec = raw.apps[app];
    if (!spec || typeof spec !== 'object') throw new Error(`${file}: missing apps.${app}`);
    assertSafeValue(`apps.${app}.contentSecurityPolicy`, spec.contentSecurityPolicy, true);
    for (const group of ['headers', 'httpsOnlyHeaders']) {
      const headers = spec[group];
      if (!headers || typeof headers !== 'object') throw new Error(`${file}: missing apps.${app}.${group}`);
      for (const [name, value] of Object.entries(headers)) {
        if (!HEADER_NAME.test(name)) throw new Error(`apps.${app}.${group}: invalid header name "${name}"`);
        if (name.toLowerCase() === 'content-security-policy') {
          throw new Error(`apps.${app}.${group}: put the CSP in contentSecurityPolicy`);
        }
        assertSafeValue(`apps.${app}.${group}.${name}`, value, false);
      }
    }
    if (spec.cloudOnlySources !== undefined) {
      const sources = spec.cloudOnlySources;
      if (!Array.isArray(sources)) throw new Error(`apps.${app}.cloudOnlySources: expected an array`);
      const tokens = new Set(String(spec.contentSecurityPolicy).split(/[\s;]+/));
      for (const source of sources) {
        if (typeof source !== 'string' || !/^https:\/\/[a-z0-9.-]+$/.test(source)) {
          throw new Error(`apps.${app}.cloudOnlySources: "${String(source)}" is not an https origin`);
        }
        if (!tokens.has(source)) throw new Error(`apps.${app}.cloudOnlySources: "${source}" is not in the CSP`);
      }
    }
    if (spec.crossOriginResourcePaths !== undefined) {
      const paths = spec.crossOriginResourcePaths;
      if (!Array.isArray(paths)) throw new Error(`apps.${app}.crossOriginResourcePaths: expected an array`);
      if (!(CORP_HEADER in spec.headers)) throw new Error(`apps.${app}: crossOriginResourcePaths needs ${CORP_HEADER} in headers`);
      for (const p of paths) {
        if (typeof p !== 'string' || !/^\/[a-z0-9-]+(\.[a-z0-9]+)+$/.test(p)) {
          throw new Error(`apps.${app}.crossOriginResourcePaths: "${String(p)}" must be a top-level file such as /og-image.png`);
        }
      }
    }
  }
  return /** @type {HeaderConfig} */ (raw);
}

/**
 * Validates an API origin for a CSP source list and returns it in canonical form: '' (no API) or
 * scheme://host[:port]. One trailing slash is tolerated. Anything else (paths, credentials, query
 * strings, other schemes, unusual characters) throws, so a typo can never produce a broken or
 * widened policy. The container applies the same rules in infra/docker/api-origin.envsh.
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function normalizeApiOrigin(value) {
  const input = (value ?? '').trim();
  if (input === '') return '';
  const candidate = input.endsWith('/') ? input.slice(0, -1) : input;
  if (!/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(candidate)) {
    throw new Error(
      `Invalid API origin "${input}". Use scheme://host[:port] with no path, for example http://localhost:8000.`,
    );
  }
  return new URL(candidate).origin;
}

/**
 * Substitutes ${API_ORIGIN} and normalises whitespace. Without an API origin the app runs device-only, so the
 * cloud-only sources (the Firebase Auth endpoints) are removed as well: an injected script could otherwise use
 * them to send data to an attacker's own Firebase project.
 * @param {string} template
 * @param {{ apiOrigin?: string | null, cloudOnlySources?: readonly string[] }} [options]
 * @returns {string}
 */
export function renderCsp(template, { apiOrigin = '', cloudOnlySources = [] } = {}) {
  const origin = normalizeApiOrigin(apiOrigin);
  const drop = new Set(origin === '' ? cloudOnlySources : []);
  return template
    .split(API_ORIGIN_PLACEHOLDER)
    .join(origin)
    .split(';')
    .map((directive) => directive.trim().split(/\s+/).filter((token) => token !== '' && !drop.has(token)).join(' '))
    .filter((directive) => directive !== '')
    .join('; ');
}

/**
 * The full set of security headers for one app. `pathname` selects the per-path Cross-Origin-Resource-Policy
 * (crossOriginResourcePaths); without it, the headers for every other path are returned.
 * @param {HeaderConfig} config
 * @param {AppName} app
 * @param {{ apiOrigin?: string | null, https?: boolean, pathname?: string }} [options]
 * @returns {Record<string, string>}
 */
export function resolveHeaders(config, app, { apiOrigin = '', https = false, pathname = '' } = {}) {
  const spec = config.apps[app];
  const csp = renderCsp(spec.contentSecurityPolicy, { apiOrigin, cloudOnlySources: spec.cloudOnlySources ?? [] });
  /** @type {Record<string, string>} */
  const headers = { 'Content-Security-Policy': csp, ...spec.headers };
  if (https) Object.assign(headers, spec.httpsOnlyHeaders);
  if (pathname !== '' && (spec.crossOriginResourcePaths ?? []).includes(pathname)) headers[CORP_HEADER] = 'cross-origin';
  return headers;
}

/**
 * Parses a CSP into directive name (lower case) -> source list. Throws on duplicate directives,
 * which browsers would silently ignore.
 * @param {string} policy
 * @returns {Map<string, string[]>}
 */
export function parseCsp(policy) {
  /** @type {Map<string, string[]>} */
  const directives = new Map();
  for (const part of policy.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const [name, ...sources] = tokens;
    const key = name.toLowerCase();
    if (directives.has(key)) throw new Error(`Duplicate CSP directive "${key}"`);
    directives.set(key, sources);
  }
  return directives;
}

/**
 * How a normalised request path is served. Mirrors the nginx locations written by
 * infra/render-nginx.mjs, in nginx's precedence order:
 *   = /index.html                -> 'index'  (revalidate)
 *   ^~ /assets/                  -> 'asset'  (file or 404, immutable)
 *   ~ /\.   (hidden segment)     -> 'hidden' (404, no-store)
 *   ~* \.wasm$                   -> 'wasm'   (file or 404, application/wasm, revalidate)
 *   strict prefixes              -> 'strict' (file or 404, revalidate)
 *   ~ <client routes>            -> 'spa'    (file, <path>.html or /index.html with 200, revalidate)
 *   /                            -> 'other'  (file, or 404 with /404.html or the SPA shell as the body)
 * @param {AppName} app
 * @param {string} pathname decoded, normalised path starting with '/'
 * @returns {Route}
 */
export function routeFor(app, pathname) {
  /** @param {RouteKind} kind @param {string} cacheControl @returns {Route} */
  const route = (kind, cacheControl) => ({
    kind,
    cacheControl,
    spaFallback: kind === 'spa',
    notFoundShell: kind === 'other',
  });
  if (pathname === '/index.html') return route('index', CACHE.revalidate);
  if (pathname.startsWith('/assets/')) return route('asset', CACHE.immutable);
  if (pathname.includes('/.')) return route('hidden', CACHE.none);
  if (/\.wasm$/i.test(pathname)) return route('wasm', CACHE.revalidate);
  if (STRICT_PREFIXES[app].some((prefix) => pathname.startsWith(prefix))) return route('strict', CACHE.revalidate);
  if (isClientRoute(app, pathname)) return route('spa', CACHE.revalidate);
  return route('other', CACHE.revalidate);
}
