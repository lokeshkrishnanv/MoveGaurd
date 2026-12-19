/**
 * How the service worker answers one request: a pure decision, so it can be tested without a worker.
 *
 *   network           not handled: the browser fetches as usual and nothing is cached
 *   navigation        network first; the cached app shell when the network cannot be reached
 *   shell             cache first from this build's precache (/assets/ and the precached root files)
 *   files             cache first, kept on first use (/mediapipe/, /voice/)
 *   files-revalidate  the same folders when the page asked to revalidate: network first, cache when offline
 */

export type Route = 'network' | 'navigation' | 'shell' | 'files' | 'files-revalidate';

/** Never handled: the hosted functions and Vercel's analytics script always go to the network and are never cached. */
export const NETWORK_ONLY_PREFIXES: readonly string[] = ['/api/', '/_vercel/'];

/** Content-hashed build output: a path never changes its content, so it can be served from the cache first. */
export const ASSETS_PREFIX = '/assets/';

/**
 * Large self-hosted files kept after their first use, so an assessment that ran online once also runs offline:
 * the MediaPipe runtime (one of its two variants is ever loaded, so neither is precached) and the voice cues.
 * The pose models (/models/) are not listed: services/pose/model.ts already keeps each model in its own cache on
 * first download and reads it from there before the network, so a second copy here would only cost 6 to 9 MB.
 */
export const RUNTIME_PREFIXES: readonly string[] = ['/mediapipe/', '/voice/'];

export interface RouteRequest {
  method: string;
  /** Absolute URL. */
  url: string;
  /** Request.mode: 'navigate' for page loads. */
  mode: string;
  /** Request.cache. */
  cache?: string;
  /** Whether the request has a Range header (media elements). */
  range?: boolean;
}

export interface RouteContext {
  /** The worker's origin (self.location.origin). */
  origin: string;
  /** Paths precached by this build. */
  precached: ReadonlySet<string>;
}

function startsWithAny(path: string, prefixes: readonly string[]): boolean {
  // '/api' itself counts as well as '/api/...'.
  return prefixes.some((prefix) => path.startsWith(prefix) || path === prefix.slice(0, -1));
}

export function routeRequest(request: RouteRequest, context: RouteContext): Route {
  // Only reads can be answered from a cache.
  if (request.method !== 'GET') return 'network';
  // A request the worker itself could not repeat (a long-standing Chrome DevTools quirk).
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return 'network';
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'network';
  }
  // Other origins (and other schemes) are left to the browser and its CSP.
  if (url.origin !== context.origin) return 'network';
  const path = url.pathname;
  if (startsWithAny(path, NETWORK_ONLY_PREFIXES)) return 'network';
  if (request.mode === 'navigate') return 'navigation';
  // Partial responses (206) cannot be stored, and serving a whole file to a range request is not always accepted.
  if (request.range) return 'network';
  if (path.startsWith(ASSETS_PREFIX) || context.precached.has(path)) return 'shell';
  if (startsWithAny(path, RUNTIME_PREFIXES)) {
    if (request.cache === 'no-store') return 'network';
    // The voice manifest is fetched with cache: 'no-cache' on purpose: fresh when online, the kept copy offline.
    return request.cache === 'no-cache' || request.cache === 'reload' ? 'files-revalidate' : 'files';
  }
  return 'network';
}
