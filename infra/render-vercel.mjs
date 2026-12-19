#!/usr/bin/env node
// @ts-check
/**
 * Generates the Vercel configuration (vercel.json) of both sites from infra/security-headers.json and the
 * routing rules in infra/headers.mjs, so production on Vercel sends the same headers, cache rules and 404s as
 * nginx (infra/render-nginx.mjs) and the local preview (scripts/serve-static.mjs).
 *
 *   node infra/render-vercel.mjs           write apps/app/vercel.json
 *   node infra/render-vercel.mjs --check   exit 1 if apps/app/vercel.json is out of date
 *
 * scripts/deploy-vercel.mjs renders both configurations again when it stages a deployment (the landing site has
 * no committed vercel.json) and refuses to deploy while apps/app/vercel.json is out of date, so a hand edit
 * there cannot silently weaken production. Vercel specifics:
 *  - Static files take precedence over rewrites, so only the client routes are rewritten (to /index.html, or to
 *    <route>.html when the build has a page of that name). Every other path matches nothing, and Vercel answers it
 *    with /404.html and status 404. The deploy script stages 404.html as a copy of index.html, so the SPA renders
 *    its not-found page. There is deliberately no catch-all rewrite: it would turn every 404 into a 200.
 *  - Vercel does not document which rule wins when two header rules set the same header, so rules that set the
 *    same header never match the same path.
 *  - The Vercel deployment is device-only: the CSP gets no API origin, and therefore none of the cloud-only
 *    Firebase Auth origins (renderCsp). scripts/deploy-vercel.mjs checks that the app build is device-only.
 *  - Vercel serves HTTPS only, so the HTTPS-only headers are always sent.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CACHE, CLIENT_ROUTES, CORP_HEADER, loadHeaderConfig, resolveHeaders } from './headers.mjs';

/** @typedef {import('./headers.mjs').AppName} AppName */
/** @typedef {import('./headers.mjs').HeaderConfig} HeaderConfig */
/** @typedef {{ key: string, value: string }} VercelHeader */
/** @typedef {{ source: string, headers: VercelHeader[] }} VercelHeaderRule */
/** @typedef {{ source: string, destination: string }} VercelRewrite */
/**
 * @typedef {object} VercelConfig
 * @property {string} $schema
 * @property {boolean} cleanUrls
 * @property {boolean} trailingSlash
 * @property {Record<string, { maxDuration: number }>} [functions]
 * @property {VercelRewrite[]} rewrites
 * @property {VercelHeaderRule[]} headers
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP_VERCEL_JSON = path.resolve(here, '..', 'apps', 'app', 'vercel.json');

/** Serverless functions of the app project (apps/app/api), deployed with scripts/deploy-vercel.mjs --with-api. */
export const FUNCTIONS = Object.freeze({ 'api/*.ts': Object.freeze({ maxDuration: 30 }) });

/**
 * Paths whose Cache-Control comes from elsewhere: content-hashed assets (immutable), the app's functions
 * (no-store) and Vercel's own /_vercel/ routes (Web Analytics), which keep Vercel's defaults.
 * @type {Readonly<Record<AppName, readonly string[]>>}
 */
const OWN_CACHE_RULES = Object.freeze({
  landing: Object.freeze(['assets/', '_vercel/']),
  app: Object.freeze(['assets/', 'api/', '_vercel/']),
});

/**
 * @typedef {object} VercelOptions
 * @property {boolean} [withApi] include the serverless functions (app only)
 * @property {readonly string[]} [pages] names of the .html files at the root of the deployment; a client route
 *   with a page of its own (privacy.html for /privacy) is rewritten to it instead of /index.html
 */

/**
 * @param {AppName} app
 * @param {VercelOptions} [options]
 * @param {HeaderConfig} [config]
 * @returns {VercelConfig}
 */
export function renderVercelConfig(app, { withApi = false, pages = [] } = {}, config = loadHeaderConfig()) {
  const security = resolveHeaders(config, app, { apiOrigin: '', https: true });
  // Files other sites may embed get their own Cross-Origin-Resource-Policy rule; the default rule excludes them.
  const embeddable = config.apps[app].crossOriginResourcePaths ?? [];
  const shared = Object.entries(security).filter(([key]) => embeddable.length === 0 || key !== CORP_HEADER);
  /** @type {VercelHeaderRule[]} */
  const corpRules =
    embeddable.length === 0
      ? []
      : [
          {
            source: `/((?!${embeddable.map((p) => p.slice(1).replace(/\./g, '\\.')).join('|')}).*)`,
            headers: [{ key: CORP_HEADER, value: security[CORP_HEADER] }],
          },
          ...embeddable.map((p) => ({ source: p, headers: [{ key: CORP_HEADER, value: 'cross-origin' }] })),
        ];
  /** @type {VercelConfig} */
  const out = {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    trailingSlash: false,
    rewrites: CLIENT_ROUTES[app]
      .filter((route) => route !== '/')
      .map((route) => {
        const page = `${route.slice(1)}.html`;
        return { source: route, destination: pages.includes(page) ? `/${page}` : '/index.html' };
      }),
    headers: [
      { source: '/(.*)', headers: shared.map(([key, value]) => ({ key, value })) },
      ...corpRules,
      { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: CACHE.immutable }] },
      { source: `/((?!${OWN_CACHE_RULES[app].join('|')}).*)`, headers: [{ key: 'Cache-Control', value: CACHE.revalidate }] },
      ...(app === 'app' ? [{ source: '/api/(.*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] }] : []),
    ],
  };
  if (app !== 'app' || !withApi) return out;
  const { $schema, ...rest } = out;
  return { $schema, functions: { ...FUNCTIONS }, ...rest };
}

/**
 * The committed apps/app/vercel.json: the app configuration with the functions and without pre-rendered pages.
 * @param {HeaderConfig} [config]
 * @returns {string}
 */
export function renderAppVercelJson(config = loadHeaderConfig()) {
  return `${JSON.stringify(renderVercelConfig('app', { withApi: true }, config), null, 2)}\n`;
}

/**
 * @param {{ check?: boolean }} [options]
 * @returns {{ file: string, upToDate: boolean }}
 */
export function renderAppConfig({ check = false } = {}) {
  const expected = renderAppVercelJson();
  const current = fs.existsSync(APP_VERCEL_JSON) ? fs.readFileSync(APP_VERCEL_JSON, 'utf8').replace(/\r\n/g, '\n') : null;
  const upToDate = current === expected;
  if (!check && !upToDate) fs.writeFileSync(APP_VERCEL_JSON, expected);
  return { file: APP_VERCEL_JSON, upToDate };
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = pathToFileURL(path.resolve(entry)).href;
  const b = import.meta.url;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMain()) {
  const check = process.argv.includes('--check');
  const result = renderAppConfig({ check });
  const rel = path.relative(process.cwd(), result.file);
  if (check) console.log(`[render-vercel] ${rel}: ${result.upToDate ? 'up to date' : 'OUT OF DATE'}`);
  else console.log(`[render-vercel] ${rel}: ${result.upToDate ? 'unchanged' : 'written'}`);
  if (check && !result.upToDate) {
    console.error('[render-vercel] Run `node infra/render-vercel.mjs` and commit the result.');
    process.exitCode = 1;
  }
}
