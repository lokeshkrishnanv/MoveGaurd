/**
 * The MoveGuard service worker: once the app has been opened online, it reopens, reloads and changes pages offline.
 *
 * - install: precaches this build's shell, every JS and CSS chunk, the fonts, theme-init.js, the icons and the web
 *   manifest into a cache named after the build. A failed download fails the install, so a half-filled cache is
 *   never used.
 * - activate: deletes this worker's caches of other builds (only `mg-sw-*` caches), then controls the open pages.
 * - fetch: see routing.ts. Only complete same-origin 200 responses are stored: never errors, partial responses,
 *   other origins, writes, /api/ or /_vercel/.
 * - updates: a new worker waits instead of calling skipWaiting on its own, so files never change under a running
 *   page (a capture, for example). A page that already runs the new build may ask it to take over, and it does so
 *   only while that page is the app's only window, so no page is left on the old build.
 */
import { filesCacheName, shellCacheName, type ServiceWorkerManifest } from './manifest';
import { ACTIVATE_MESSAGE, CACHE_PREFIX } from './protocol';
import { ASSETS_PREFIX, routeRequest, type Route } from './routing';
import type { SwFetchEvent, SwScope } from './types';

/** A whole same-origin file: status 200 (not partial, not an error) and readable (not opaque). */
function isComplete(response: Response): boolean {
  return response.status === 200 && response.type === 'basic';
}

/** Worth storing: complete, not redirected, and the server does not forbid storing it. */
export function isCacheable(response: Response): boolean {
  return isComplete(response) && !response.redirected && !/\bno-store\b/i.test(response.headers.get('Cache-Control') ?? '');
}

/** Page loads refuse redirected responses, so a redirected precache download is stored as a plain one. */
async function withoutRedirect(response: Response): Promise<Response> {
  if (!response.redirected) return response;
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
}

function clientId(source: unknown): unknown {
  return typeof source === 'object' && source !== null && 'id' in source ? (source as { id: unknown }).id : undefined;
}

export function startServiceWorker(scope: SwScope, manifest: ServiceWorkerManifest): void {
  const shellCache = shellCacheName(manifest);
  const filesCache = filesCacheName(manifest);
  const precached: ReadonlySet<string> = new Set(manifest.precache);

  const match = (request: Request | string, cacheName: string): Promise<Response | undefined> =>
    scope.caches.match(request, { cacheName, ignoreVary: true });

  /** Stores a copy of a response that is being handed to the page. Never fails the request. */
  const keep = (event: SwFetchEvent, cacheName: string, response: Response): void => {
    const copy = response.clone();
    event.waitUntil(
      scope.caches
        .open(cacheName)
        .then((cache) => cache.put(event.request, copy))
        .catch(() => undefined),
    );
  };

  async function precache(): Promise<void> {
    const cache = await scope.caches.open(shellCache);
    await Promise.all(
      manifest.precache.map(async (path) => {
        // A retried install keeps what an interrupted one stored: same build, same files.
        if (await cache.match(path)) return;
        const response = await scope.fetch(path);
        if (!isComplete(response)) throw new Error(`Precaching ${path} failed (HTTP ${response.status})`);
        await cache.put(path, await withoutRedirect(response));
      }),
    );
  }

  async function activate(): Promise<void> {
    // A newer worker that is already installing or waiting cleans up when it activates; deleting now could remove
    // the cache it is filling.
    if (!scope.registration.installing && !scope.registration.waiting) {
      const current = new Set([shellCache, filesCache]);
      const names = await scope.caches.keys();
      await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && !current.has(name)).map((name) => scope.caches.delete(name)));
    }
    // The page that installed the worker on the first visit uses it from now on, so what it loads next is kept too.
    await scope.clients.claim();
  }

  async function navigation(request: Request): Promise<Response> {
    try {
      // Real status codes (a 404 for an unknown path) pass through, and the shell is never replaced by a page from
      // the network: it must stay the one whose chunks were precached with it.
      return await scope.fetch(request);
    } catch (error) {
      const shell = await match(manifest.shell, shellCache);
      if (shell) return shell;
      throw error;
    }
  }

  async function cacheFirst(event: SwFetchEvent, cacheName: string, store: boolean): Promise<Response> {
    const cached = await match(event.request, cacheName);
    if (cached) return cached;
    const response = await scope.fetch(event.request);
    if (store && isCacheable(response)) keep(event, cacheName, response);
    return response;
  }

  async function networkFirst(event: SwFetchEvent, cacheName: string): Promise<Response> {
    try {
      const response = await scope.fetch(event.request);
      if (isCacheable(response)) keep(event, cacheName, response);
      return response;
    } catch (error) {
      const cached = await match(event.request, cacheName);
      if (cached) return cached;
      throw error;
    }
  }

  function respond(route: Exclude<Route, 'network'>, event: SwFetchEvent): Promise<Response> {
    switch (route) {
      case 'navigation':
        return navigation(event.request);
      case 'shell':
        // A hashed file never changes, so one missing from the precache may be stored; the other root files come
        // only from this build's precache.
        return cacheFirst(event, shellCache, new URL(event.request.url).pathname.startsWith(ASSETS_PREFIX));
      case 'files':
        return cacheFirst(event, filesCache, true);
      case 'files-revalidate':
        return networkFirst(event, filesCache);
    }
  }

  async function activateIfOnlyWindow(entry: unknown, source: unknown): Promise<void> {
    if (typeof entry !== 'string') return;
    let url: URL;
    try {
      url = new URL(entry, scope.location.origin);
    } catch {
      return;
    }
    // A page of another build: taking over would change the files under it.
    if (url.origin !== scope.location.origin || !precached.has(url.pathname)) return;
    // Any other window may still run the old build, so the worker keeps waiting until it is gone.
    const windows = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sender = clientId(source);
    if (windows.length !== 1 || sender === undefined || windows[0].id !== sender) return;
    await scope.skipWaiting();
  }

  scope.addEventListener('install', (event) => event.waitUntil(precache()));
  scope.addEventListener('activate', (event) => event.waitUntil(activate()));
  scope.addEventListener('fetch', (event) => {
    const { request } = event;
    const route = routeRequest(
      { method: request.method, url: request.url, mode: request.mode, cache: request.cache, range: request.headers.has('range') },
      { origin: scope.location.origin, precached },
    );
    if (route !== 'network') event.respondWith(respond(route, event));
  });
  scope.addEventListener('message', (event) => {
    const data = event.data;
    if (typeof data !== 'object' || data === null || (data as { type?: unknown }).type !== ACTIVATE_MESSAGE) return;
    event.waitUntil(activateIfOnlyWindow((data as { entry?: unknown }).entry, event.source));
  });
}
