#!/usr/bin/env node
// @ts-check
/**
 * Generates infra/nginx/<app>.conf.template from infra/security-headers.json.
 *
 *   node infra/render-nginx.mjs           write both templates
 *   node infra/render-nginx.mjs --check   exit 1 if a committed template is out of date
 *
 * Every location block repeats the full header set because nginx drops inherited add_header
 * directives in any block that declares its own (and each block sets its own Cache-Control).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APP_NAMES, CACHE, CORP_HEADER, STRICT_PREFIXES, clientRoutesRegexSource, loadHeaderConfig } from './headers.mjs';

/** @typedef {import('./headers.mjs').AppName} AppName */
/** @typedef {import('./headers.mjs').HeaderConfig} HeaderConfig */

const here = path.dirname(fileURLToPath(import.meta.url));
export const NGINX_DIR = path.join(here, 'nginx');

/**
 * @param {AppName} app
 * @returns {string}
 */
export function templatePath(app) {
  return path.join(NGINX_DIR, `${app}.conf.template`);
}

/** Environment variables each template expects envsubst to fill (NGINX_ENVSUBST_FILTER in the Dockerfiles). */
export const TEMPLATE_VARIABLES = Object.freeze({
  landing: Object.freeze(['PORT']),
  app: Object.freeze(['PORT', 'API_ORIGIN']),
});

const INDENT = '    ';

/**
 * Security headers use `always` so error responses carry them too. Cache-Control does not (nginx
 * then adds it only to 2xx/3xx responses), so a 404 under /assets/ is never cached as immutable;
 * the hidden-file location, which only ever answers 404, passes errorsOnly to force no-store.
 * @param {HeaderConfig} config
 * @param {AppName} app
 * @param {string} cacheControl
 * @param {boolean} errorsOnly
 * @param {Record<string, string>} overrides header values that differ in this location
 * @returns {string[]}
 */
function headerLines(config, app, cacheControl, errorsOnly, overrides) {
  const spec = config.apps[app];
  const lines = [`add_header Content-Security-Policy "${spec.contentSecurityPolicy}" always;`];
  for (const [name, value] of Object.entries({ ...spec.headers, ...overrides })) lines.push(`add_header ${name} "${value}" always;`);
  // httpsOnlyHeaders are emitted through maps defined at the top of the file (empty value = no header).
  for (const name of Object.keys(spec.httpsOnlyHeaders)) lines.push(`add_header ${name} $${httpsVariable(name)} always;`);
  lines.push(`add_header Cache-Control "${cacheControl}"${errorsOnly ? ' always' : ''};`);
  return lines;
}

/** @param {string} headerName */
function httpsVariable(headerName) {
  return `mg_https_${headerName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

/**
 * @param {HeaderConfig} config
 * @param {AppName} app
 * @param {{ comment: string[], selector: string, directives: string[], cacheControl: string, errorsOnly?: boolean, overrides?: Record<string, string> }} block
 * @returns {string[]}
 */
function location(config, app, { comment, selector, directives, cacheControl, errorsOnly = false, overrides = {} }) {
  return [
    ...comment.map((c) => `${INDENT}# ${c}`),
    `${INDENT}location ${selector} {`,
    ...directives.map((d) => `${INDENT}${INDENT}${d}`),
    ...headerLines(config, app, cacheControl, errorsOnly, overrides).map((h) => `${INDENT}${INDENT}${h}`),
    `${INDENT}}`,
    '',
  ];
}

/**
 * Renders the nginx server template for one app.
 * @param {AppName} app
 * @param {HeaderConfig} [config]
 * @returns {string}
 */
export function renderNginxTemplate(app, config = loadHeaderConfig()) {
  const spec = config.apps[app];
  const label = app === 'landing' ? 'landing site' : 'main application';
  const variables = TEMPLATE_VARIABLES[app];
  const out = [
    '# GENERATED FILE: do not edit by hand.',
    '# Source: infra/security-headers.json. Regenerate with: node infra/render-nginx.mjs',
    '#',
    `# MoveGuard ${label}: static single-page app served by unprivileged nginx (Cloud Run).`,
    `# The nginx image renders this template at container start with envsubst, limited by`,
    `# NGINX_ENVSUBST_FILTER to: ${variables.join(', ')}. PORT is the port Cloud Run assigns (default 8080).`,
  ];
  if (variables.includes('API_ORIGIN')) {
    out.push(
      '# API_ORIGIN is the API origin allowed by connect-src (exported by infra/docker/api-origin.envsh;',
      '# it defaults to the origin of the VITE_API_BASE_URL the bundle was built with).',
    );
  }
  out.push('');

  for (const [name, value] of Object.entries(spec.httpsOnlyHeaders)) {
    out.push(
      `# ${name} only for requests that reached Google's front end over HTTPS (Cloud Run sets`,
      '# X-Forwarded-Proto). nginx does not send a header whose value is empty.',
      `map $http_x_forwarded_proto $${httpsVariable(name)} {`,
      `${INDENT}default "";`,
      `${INDENT}https "${value}";`,
      '}',
      '',
    );
  }

  out.push(
    '# Cloud Logging severity derived from the response status.',
    'map $status $mg_log_severity {',
    `${INDENT}~^5 ERROR;`,
    `${INDENT}~^4 WARNING;`,
    `${INDENT}default INFO;`,
    '}',
    '',
    '# Structured access log on stdout. $uri excludes the query string. Client IPs and user agents are',
    "# not logged here (Cloud Run's request log already records them).",
    `log_format mg_json escape=json '{"severity":"$mg_log_severity","httpMethod":"$request_method","path":"$uri","status":$status,"bytes":$body_bytes_sent,"latencySeconds":$request_time}';`,
    '',
    'server {',
    `${INDENT}listen \${PORT};`,
    `${INDENT}server_name _;`,
    `${INDENT}root /usr/share/nginx/html;`,
    `${INDENT}index index.html;`,
    '',
    `${INDENT}server_tokens off;`,
    `${INDENT}absolute_redirect off;`,
    `${INDENT}charset utf-8;`,
    `${INDENT}access_log /dev/stdout mg_json;`,
    '',
    `${INDENT}# Pre-compressed .gz files (written at image build time) first, on-the-fly gzip otherwise.`,
    `${INDENT}gzip on;`,
    `${INDENT}gzip_static on;`,
    `${INDENT}gzip_vary on;`,
    `${INDENT}gzip_proxied any;`,
    `${INDENT}gzip_comp_level 6;`,
    `${INDENT}gzip_min_length 1024;`,
    `${INDENT}gzip_types text/plain text/css text/javascript application/javascript application/json application/manifest+json image/svg+xml application/wasm;`,
    '',
  );

  out.push(
    ...location(config, app, {
      comment: ['Hidden files (.git, .env, ...) are never served.'],
      selector: '~ /\\.',
      directives: ['return 404;'],
      cacheControl: CACHE.none,
      errorsOnly: true,
    }),
    ...location(config, app, {
      comment: ['Content-hashed build output: cache for a year. Missing files are real 404s, never the SPA shell.'],
      selector: '^~ /assets/',
      directives: ['try_files $uri =404;'],
      cacheControl: CACHE.immutable,
    }),
    ...location(config, app, {
      comment: ['WebAssembly must be served as application/wasm for streaming compilation.'],
      selector: '~* \\.wasm$',
      directives: ['types { }', 'default_type application/wasm;', 'try_files $uri =404;'],
      cacheControl: CACHE.revalidate,
    }),
  );

  for (const prefix of STRICT_PREFIXES[app]) {
    out.push(
      ...location(config, app, {
        comment: [`Self-hosted runtime files under ${prefix}: a missing file is a 404, never the SPA shell.`],
        selector: prefix,
        directives: ['try_files $uri =404;'],
        cacheControl: CACHE.revalidate,
      }),
    );
  }

  for (const resource of spec.crossOriginResourcePaths ?? []) {
    out.push(
      ...location(config, app, {
        comment: [`Other sites may embed ${resource} (link previews), so it is not limited to this origin.`],
        selector: `= ${resource}`,
        directives: ['try_files $uri =404;'],
        cacheControl: CACHE.revalidate,
        overrides: { [CORP_HEADER]: 'cross-origin' },
      }),
    );
  }

  out.push(
    ...location(config, app, {
      comment: ['The SPA shell is revalidated on every load so a new deployment is picked up at once.'],
      selector: '= /index.html',
      directives: [],
      cacheControl: CACHE.revalidate,
    }),
    ...location(config, app, {
      comment: [
        "Body of the 404 for unknown paths (error_page below): the build's own 404.html if it has one, otherwise",
        'the SPA shell. The status stays 404 either way, and the SPA renders its not-found page.',
      ],
      selector: '= /404.html',
      directives: ['try_files $uri /index.html;'],
      cacheControl: CACHE.revalidate,
    }),
    ...location(config, app, {
      comment: [
        `Client routes of the single-page app (CLIENT_ROUTES.${app} in infra/headers.mjs): a pre-rendered page of`,
        'that name if the build has one, otherwise the SPA shell, with status 200.',
      ],
      selector: `~ "${clientRoutesRegexSource(app)}"`,
      directives: ['try_files $uri $uri.html /index.html;'],
      cacheControl: CACHE.revalidate,
    }),
    ...location(config, app, {
      comment: [
        app === 'landing'
          ? 'Real files (favicon, theme-init.js, robots.txt). Any other path is a real 404 (body: the 404 page above).'
          : 'Real files (favicon, theme-init.js, voice cues). Any other path is a real 404 (body: the 404 page above).',
      ],
      selector: '/',
      directives: ['try_files $uri =404;', 'error_page 404 /404.html;'],
      cacheControl: CACHE.revalidate,
    }),
  );

  // Drop the blank line after the last location, then close the server block.
  if (out[out.length - 1] === '') out.pop();
  out.push('}', '');
  return out.join('\n');
}

/**
 * @param {{ check?: boolean }} [options]
 * @returns {{ app: AppName, file: string, upToDate: boolean }[]}
 */
export function renderAll({ check = false } = {}) {
  const config = loadHeaderConfig();
  return APP_NAMES.map((app) => {
    const file = templatePath(app);
    const expected = renderNginxTemplate(app, config);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
    const upToDate = current === expected;
    if (!check && !upToDate) {
      fs.mkdirSync(NGINX_DIR, { recursive: true });
      fs.writeFileSync(file, expected);
    }
    return { app, file, upToDate };
  });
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
  const results = renderAll({ check });
  for (const r of results) {
    const rel = path.relative(process.cwd(), r.file);
    if (check) console.log(`[render-nginx] ${rel}: ${r.upToDate ? 'up to date' : 'OUT OF DATE'}`);
    else console.log(`[render-nginx] ${rel}: ${r.upToDate ? 'unchanged' : 'written'}`);
  }
  if (check && results.some((r) => !r.upToDate)) {
    console.error('[render-nginx] Run `node infra/render-nginx.mjs` and commit the result.');
    process.exitCode = 1;
  }
}
