#!/usr/bin/env node
// @ts-check
/**
 * Dependency-free static server for a built MoveGuard site (a Vite `dist` folder). It sends the same
 * security headers, cache rules, 404 rules and SPA fallback as production nginx, all derived from
 * infra/security-headers.json through infra/headers.mjs. Use it to test a production build under
 * the real Content-Security-Policy.
 *
 *   node scripts/serve-static.mjs --app landing --dir apps/landing/dist --port 4190
 *   node scripts/serve-static.mjs --app app --dir apps/app/dist --port 4190 --api-origin http://localhost:8000
 *
 * Options:
 *   --app landing|app       header set to apply (required)
 *   --dir <path>            built site folder that contains index.html (required)
 *   --port <n>              port to listen on (default 4190; 0 picks a free port)
 *   --host <name>           interface to bind (default 127.0.0.1, loopback only)
 *   --api-origin <origin>   API origin for the app's connect-src, e.g. http://localhost:8000
 *   --quiet                 do not log requests
 *
 * Strict-Transport-Security is sent only for requests with X-Forwarded-Proto: https, exactly as nginx
 * does behind Cloud Run. Only GET and HEAD are served. Query strings are never logged.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isAppName, loadHeaderConfig, normalizeApiOrigin, resolveHeaders, routeFor } from '../infra/headers.mjs';

/** @typedef {import('../infra/headers.mjs').AppName} AppName */

/** @type {Readonly<Record<string, string>>} */
export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
});
const DEFAULT_MIME = 'application/octet-stream';

/**
 * Decodes and normalises a request target the way nginx normalises $uri: percent-decoding, merged
 * slashes and resolved dot segments. Returns null for input that is malformed or tries to climb
 * above the site root (answered with 400).
 * @param {string} target request target, e.g. "/a/../b?x=1"
 * @returns {string | null}
 */
export function normalizeRequestPath(target) {
  const rawPath = target.split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (!decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\')) return null;
  /** @type {string[]} */
  const segments = [];
  for (const segment of decoded.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  const trailingSlash = decoded.endsWith('/') && segments.length > 0 ? '/' : '';
  return `/${segments.join('/')}${trailingSlash}`;
}

/**
 * @param {string} root absolute site root
 * @param {string} pathname normalised request path
 * @returns {Promise<{ file: string, stat: fs.Stats } | null>} a regular file inside root, or null
 */
async function findFile(root, pathname) {
  // On Windows a colon would address an NTFS alternate data stream or a drive; never a dist file.
  if (process.platform === 'win32' && pathname.includes(':')) return null;
  const file = path.resolve(root, `.${pathname}`);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  try {
    const stat = await fs.promises.stat(file);
    return stat.isFile() ? { file, stat } : null;
  } catch {
    return null;
  }
}

/**
 * @typedef {object} StaticServerOptions
 * @property {AppName} app
 * @property {string} dir
 * @property {string} [apiOrigin]
 * @property {(line: string) => void} [log]
 */

/**
 * Creates (but does not start) the HTTP server.
 * @param {StaticServerOptions} options
 * @returns {http.Server}
 */
export function createStaticServer({ app, dir, apiOrigin = '', log = () => {} }) {
  if (!isAppName(app)) throw new Error(`--app must be "landing" or "app" (got "${String(app)}")`);
  const root = path.resolve(dir);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`${root} has no index.html. Build the site first (npm run build:${app}).`);
  }
  const config = loadHeaderConfig();
  const origin = normalizeApiOrigin(apiOrigin);
  const plainHeaders = resolveHeaders(config, app, { apiOrigin: origin, https: false });
  const httpsHeaders = resolveHeaders(config, app, { apiOrigin: origin, https: true });

  return http.createServer((req, res) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    const security = forwardedProto === 'https' ? httpsHeaders : plainHeaders;
    /** @type {string} */
    let logPath = '-';

    /**
     * @param {number} status
     * @param {Record<string, string | number>} headers
     * @param {string} [body]
     */
    const sendText = (status, headers, body = '') => {
      const payload = req.method === 'HEAD' ? '' : body;
      res.writeHead(status, {
        ...security,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        ...headers,
      });
      res.end(payload);
      log(`${req.method} ${logPath} ${status}`);
    };

    const handle = async () => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(405, { Allow: 'GET, HEAD' }, 'Method not allowed\n');
        return;
      }
      const pathname = normalizeRequestPath(req.url ?? '/');
      if (pathname === null) {
        sendText(400, {}, 'Bad request\n');
        return;
      }
      logPath = pathname;
      const route = routeFor(app, pathname);
      if (route.kind === 'hidden') {
        sendText(404, { 'Cache-Control': route.cacheControl }, 'Not found\n');
        return;
      }
      let found = await findFile(root, pathname);
      let cacheControl = route.cacheControl;
      if (!found && route.spaFallback) {
        // Same as nginx `try_files $uri /index.html`: client routes get the SPA shell.
        found = await findFile(root, '/index.html');
        cacheControl = routeFor(app, '/index.html').cacheControl;
      }
      if (!found) {
        sendText(404, {}, 'Not found\n');
        return;
      }

      const { file, stat } = found;
      const etag = `"${Math.floor(stat.mtimeMs).toString(16)}-${stat.size.toString(16)}"`;
      const headers = {
        ...security,
        'Cache-Control': cacheControl,
        ETag: etag,
        'Last-Modified': stat.mtime.toUTCString(),
      };
      const ifNoneMatch = req.headers['if-none-match'];
      if (ifNoneMatch && ifNoneMatch.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag)) {
        res.writeHead(304, headers);
        res.end();
        log(`${req.method} ${logPath} 304`);
        return;
      }
      res.writeHead(200, {
        ...headers,
        'Content-Type': MIME_TYPES[path.extname(file).toLowerCase()] ?? DEFAULT_MIME,
        'Content-Length': stat.size,
      });
      log(`${req.method} ${logPath} 200`);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    };

    handle().catch(() => {
      if (!res.headersSent) sendText(500, {}, 'Internal server error\n');
      else res.destroy();
    });
  });
}

const USAGE = `Usage: node scripts/serve-static.mjs --app landing|app --dir <dist folder> [--port 4190] [--host 127.0.0.1] [--api-origin http://localhost:8000] [--quiet]`;

/**
 * @param {string[]} argv
 * @returns {{ app: string, dir: string, port: number, host: string, apiOrigin: string, quiet: boolean, help: boolean }}
 */
export function parseArgs(argv) {
  const options = { app: '', dir: '', port: 4190, host: '127.0.0.1', apiOrigin: '', quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case '--app':
        options.app = value();
        break;
      case '--dir':
        options.dir = value();
        break;
      case '--port':
        options.port = Number(value());
        break;
      case '--host':
        options.host = value();
        break;
      case '--api-origin':
        options.apiOrigin = value();
        break;
      case '--quiet':
        options.quiet = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new Error(`Unknown option "${flag}"`);
    }
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error('--port must be an integer between 0 and 65535');
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[serve-static] ${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }
  if (!options.app || !options.dir) {
    console.error(`[serve-static] --app and --dir are required.\n${USAGE}`);
    process.exit(2);
  }
  if (options.app === 'landing' && options.apiOrigin) {
    console.warn('[serve-static] --api-origin is ignored for the landing site (its CSP allows connect-src \'self\' only).');
  }

  /** @type {http.Server} */
  let server;
  try {
    server = createStaticServer({
      app: /** @type {AppName} */ (options.app),
      dir: options.dir,
      apiOrigin: options.app === 'app' ? options.apiOrigin : '',
      log: options.quiet ? () => {} : (line) => console.log(`[serve-static] ${line}`),
    });
  } catch (error) {
    console.error(`[serve-static] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }

  server.on('error', (error) => {
    console.error(`[serve-static] ${error.message}`);
    process.exit(1);
  });
  server.listen(options.port, options.host, () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    const host = options.host.includes(':') ? `[${options.host}]` : options.host;
    const csp = resolveHeaders(loadHeaderConfig(), /** @type {AppName} */ (options.app), {
      apiOrigin: options.app === 'app' ? options.apiOrigin : '',
    })['Content-Security-Policy'];
    console.log(`[serve-static] ${options.app} build from ${path.resolve(options.dir)}`);
    console.log(`[serve-static] Content-Security-Policy: ${csp}`);
    console.log(`[serve-static] listening on http://${host}:${port}/ (Ctrl+C to stop)`);
  });

  const stop = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = pathToFileURL(path.resolve(entry)).href;
  const b = import.meta.url;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMain()) main();
