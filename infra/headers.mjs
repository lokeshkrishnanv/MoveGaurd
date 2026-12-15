// @ts-check
/**
 * Shared, dependency-free helpers for infra/security-headers.json.
 *
 * Used by infra/render-nginx.mjs (nginx templates), scripts/serve-static.mjs (local production
 * preview) and infra/*.test.ts, so every consumer derives the headers, cache rules and 404/SPA
 * routing in exactly the same way.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @typedef {'landing' | 'app'} AppName */

/**
 * @typedef {object} AppHeaderSpec
 * @property {string} contentSecurityPolicy CSP template; the app's may contain ${API_ORIGIN}
 * @property {Record<string, string>} headers sent on every response
 * @property {Record<string, string>} httpsOnlyHeaders sent only when the request arrived over HTTPS
 */

/**
 * @typedef {object} HeaderConfig
 * @property {Record<string, string>} placeholders
 * @property {Record<AppName, AppHeaderSpec>} apps
 */

/**
 * @typedef {'index' | 'asset' | 'hidden' | 'wasm' | 'strict' | 'spa'} RouteKind
 * @typedef {object} Route
 * @property {RouteKind} kind
 * @property {string} cacheControl Cache-Control for successful (2xx/304) responses. Error responses
 *   carry none, except 'hidden' routes, which only ever answer 404 and send this value on it.
 * @property {boolean} spaFallback true when a missing file is answered with /index.html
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
 * Substitutes ${API_ORIGIN} and normalises whitespace.
 * @param {string} template
 * @param {{ apiOrigin?: string | null }} [options]
 * @returns {string}
 */
export function renderCsp(template, { apiOrigin = '' } = {}) {
  const origin = normalizeApiOrigin(apiOrigin);
  return template
    .split(API_ORIGIN_PLACEHOLDER)
    .join(origin)
    .replace(/\s+/g, ' ')
    .replace(/ ;/g, ';')
    .trim();
}

/**
 * The full set of security headers for one app.
 * @param {HeaderConfig} config
 * @param {AppName} app
 * @param {{ apiOrigin?: string | null, https?: boolean }} [options]
 * @returns {Record<string, string>}
 */
export function resolveHeaders(config, app, { apiOrigin = '', https = false } = {}) {
  const spec = config.apps[app];
  /** @type {Record<string, string>} */
  const headers = { 'Content-Security-Policy': renderCsp(spec.contentSecurityPolicy, { apiOrigin }), ...spec.headers };
  if (https) Object.assign(headers, spec.httpsOnlyHeaders);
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
 *   /                            -> 'spa'    (file or /index.html, revalidate)
 * @param {AppName} app
 * @param {string} pathname decoded, normalised path starting with '/'
 * @returns {Route}
 */
export function routeFor(app, pathname) {
  if (pathname === '/index.html') return { kind: 'index', cacheControl: CACHE.revalidate, spaFallback: false };
  if (pathname.startsWith('/assets/')) return { kind: 'asset', cacheControl: CACHE.immutable, spaFallback: false };
  if (pathname.includes('/.')) return { kind: 'hidden', cacheControl: CACHE.none, spaFallback: false };
  if (/\.wasm$/i.test(pathname)) return { kind: 'wasm', cacheControl: CACHE.revalidate, spaFallback: false };
  if (STRICT_PREFIXES[app].some((prefix) => pathname.startsWith(prefix))) {
    return { kind: 'strict', cacheControl: CACHE.revalidate, spaFallback: false };
  }
  return { kind: 'spa', cacheControl: CACHE.revalidate, spaFallback: true };
}
