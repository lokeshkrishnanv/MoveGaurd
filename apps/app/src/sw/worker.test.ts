// @vitest-environment node
/**
 * p16-offline: the service worker's install, activate, fetch and update behaviour against an in-memory worker scope
 * and Cache Storage. What a real browser does with it is checked end to end with a production build.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { filesCacheName, shellCacheName, type ServiceWorkerManifest } from './manifest';
import { ACTIVATE_MESSAGE } from './protocol';
import type { SwClient, SwExtendableEvent, SwFetchEvent, SwMessageEvent, SwScope } from './types';
import { isCacheable, startServiceWorker } from './worker';

const ORIGIN = 'https://moveguard-app.vercel.app';
const MANIFEST: ServiceWorkerManifest = {
  version: 'build2',
  filesVersion: 'files1',
  shell: '/index.html',
  precache: ['/index.html', '/theme-init.js', '/assets/index-New.js', '/assets/LibraryPage-New.js'],
};
const SHELL = shellCacheName(MANIFEST);
const FILES = filesCacheName(MANIFEST);

const key = (request: Request | string) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;

class MemoryCache {
  readonly entries = new Map<string, Response>();
  async match(request: Request | string) {
    return this.entries.get(key(request))?.clone();
  }
  async put(request: Request | string, response: Response) {
    this.entries.set(key(request), response);
  }
}

class MemoryCacheStorage {
  readonly caches = new Map<string, MemoryCache>();
  async open(name: string) {
    if (!this.caches.has(name)) this.caches.set(name, new MemoryCache());
    return this.caches.get(name)!;
  }
  async match(request: Request | string, options: { cacheName?: string } = {}) {
    const names = options.cacheName ? [options.cacheName] : [...this.caches.keys()];
    for (const name of names) {
      const found = await this.caches.get(name)?.match(request);
      if (found) return found;
    }
    return undefined;
  }
  async keys() {
    return [...this.caches.keys()];
  }
  async delete(name: string) {
    return this.caches.delete(name);
  }
}

/** A same-origin network response (`type` is 'basic', as fetch() returns it in a worker). */
function served(body: string, status = 200, headers: Record<string, string> = {}): Response {
  const response = new Response(status === 204 ? null : body, { status, headers });
  Object.defineProperty(response, 'type', { value: 'basic' });
  return response;
}

function requestFor(path: string, init: { method?: string; mode?: string; cache?: string; headers?: Record<string, string> } = {}): Request {
  return {
    url: new URL(path, ORIGIN).href,
    method: init.method ?? 'GET',
    mode: init.mode ?? 'cors',
    cache: init.cache ?? 'default',
    headers: new Headers(init.headers),
  } as unknown as Request;
}

let storage: MemoryCacheStorage;
let network: Map<string, () => Response>;
let online: boolean;
let windows: SwClient[];
let registration: { installing: unknown; waiting: unknown };
let listeners: Map<string, (event: never) => void>;
let scope: SwScope & { skipWaiting: ReturnType<typeof vi.fn>; clients: { claim: ReturnType<typeof vi.fn> } };

beforeEach(() => {
  storage = new MemoryCacheStorage();
  network = new Map();
  online = true;
  windows = [{ id: 'tab-1' }];
  registration = { installing: null, waiting: null };
  listeners = new Map();
  for (const path of MANIFEST.precache) network.set(key(path), () => served(`content of ${path}`));
  const fetchFn = vi.fn(async (input: Request | string) => {
    if (!online) throw new TypeError('Failed to fetch');
    const make = network.get(key(input));
    return make ? make() : served('Not found', 404);
  });
  scope = {
    location: { origin: ORIGIN },
    caches: storage as unknown as CacheStorage,
    clients: { matchAll: vi.fn(async () => windows), claim: vi.fn(async () => undefined) },
    registration,
    fetch: fetchFn,
    skipWaiting: vi.fn(async () => undefined),
    addEventListener: (type: string, listener: (event: never) => void) => listeners.set(type, listener),
  } as unknown as typeof scope;
  startServiceWorker(scope, MANIFEST);
});

async function lifecycle(type: 'install' | 'activate'): Promise<void> {
  const pending: Promise<unknown>[] = [];
  const event: SwExtendableEvent = { waitUntil: (promise) => void pending.push(promise) };
  (listeners.get(type) as (event: SwExtendableEvent) => void)(event);
  await Promise.all(pending);
}

/** Dispatches a fetch event. Resolves to undefined when the worker leaves the request to the browser. */
async function dispatchFetch(request: Request): Promise<Response | undefined> {
  const pending: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  const event: SwFetchEvent = { request, respondWith: (response) => void (answer = response), waitUntil: (promise) => void pending.push(promise) };
  (listeners.get('fetch') as (event: SwFetchEvent) => void)(event);
  const response = answer ? await answer : undefined;
  await Promise.all(pending);
  return response;
}

async function message(data: unknown, source: unknown): Promise<void> {
  const pending: Promise<unknown>[] = [];
  const event: SwMessageEvent = { data, source, waitUntil: (promise) => void pending.push(promise) };
  (listeners.get('message') as (event: SwMessageEvent) => void)(event);
  await Promise.all(pending);
}

const cached = (cacheName: string) => [...(storage.caches.get(cacheName)?.entries.keys() ?? [])].map((url) => new URL(url).pathname).sort();

describe('install', () => {
  it('precaches every file of the manifest into a cache named after the build', async () => {
    await lifecycle('install');
    expect(cached(SHELL)).toEqual([...MANIFEST.precache].sort());
  });

  it('fails when a file cannot be downloaded completely, so a half-filled cache is never used', async () => {
    network.set(key('/assets/LibraryPage-New.js'), () => served('gone', 404));
    await expect(lifecycle('install')).rejects.toThrow(/LibraryPage-New\.js failed \(HTTP 404\)/);
  });

  it('stores a redirected download as a plain response, because page loads refuse redirected ones', async () => {
    network.set(key('/index.html'), () => {
      const response = served('shell after a redirect');
      Object.defineProperty(response, 'redirected', { value: true });
      return response;
    });
    await lifecycle('install');
    const stored = storage.caches.get(SHELL)!.entries.get(key('/index.html'))!;
    expect(stored.redirected).toBe(false);
    expect(await stored.clone().text()).toBe('shell after a redirect');
  });
});

describe('activate', () => {
  it("deletes this worker's caches of other builds only, then controls open pages", async () => {
    for (const name of ['mg-sw-shell-build1', 'mg-sw-files-files0', SHELL, FILES, 'mg-pose-models-v1', 'another-app']) await storage.open(name);
    await lifecycle('activate');
    expect((await storage.keys()).sort()).toEqual([FILES, SHELL, 'another-app', 'mg-pose-models-v1'].sort());
    expect(scope.clients.claim).toHaveBeenCalledOnce();
  });

  it('leaves old caches to a newer worker that is already on its way', async () => {
    await storage.open('mg-sw-shell-build3');
    registration.waiting = {};
    await lifecycle('activate');
    expect(await storage.keys()).toContain('mg-sw-shell-build3');
  });
});

describe('page loads', () => {
  beforeEach(() => lifecycle('install'));

  it('come from the network while online, real 404s included, and never replace the cached shell', async () => {
    network.set(key('/dashboard'), () => served('newer shell from the network'));
    expect(await (await dispatchFetch(requestFor('/dashboard', { mode: 'navigate' })))!.text()).toBe('newer shell from the network');
    expect((await dispatchFetch(requestFor('/this-does-not-exist', { mode: 'navigate' })))!.status).toBe(404);
    expect(await (await storage.match('/index.html', { cacheName: SHELL }))!.text()).toBe('content of /index.html');
  });

  it('fall back to the cached shell for every route while offline', async () => {
    online = false;
    for (const path of ['/', '/dashboard', '/exercises', '/assess/squat']) {
      const response = await dispatchFetch(requestFor(path, { mode: 'navigate' }));
      expect(await response!.text(), path).toBe('content of /index.html');
    }
  });

  it('fail as usual offline when nothing was cached yet', async () => {
    await storage.delete(SHELL);
    online = false;
    await expect(dispatchFetch(requestFor('/dashboard', { mode: 'navigate' }))).rejects.toThrow('Failed to fetch');
  });
});

describe('files', () => {
  beforeEach(() => lifecycle('install'));

  it('serves precached chunks without the network, so lazy routes open offline', async () => {
    online = false;
    expect(await (await dispatchFetch(requestFor('/assets/LibraryPage-New.js')))!.text()).toBe('content of /assets/LibraryPage-New.js');
    expect(await (await dispatchFetch(requestFor('/theme-init.js', { mode: 'no-cors' })))!.text()).toBe('content of /theme-init.js');
  });

  it('keeps the MediaPipe runtime and voice cues after their first use', async () => {
    network.set(key('/mediapipe/wasm/vision_wasm_internal.wasm'), () => served('wasm', 200, { 'Content-Type': 'application/wasm' }));
    network.set(key('/voice/sarah/trunk_steady.mp3'), () => served('mp3'));
    await dispatchFetch(requestFor('/mediapipe/wasm/vision_wasm_internal.wasm'));
    await dispatchFetch(requestFor('/voice/sarah/trunk_steady.mp3'));
    online = false;
    const wasm = await dispatchFetch(requestFor('/mediapipe/wasm/vision_wasm_internal.wasm'));
    expect(wasm!.headers.get('Content-Type')).toBe('application/wasm');
    expect(await (await dispatchFetch(requestFor('/voice/sarah/trunk_steady.mp3')))!.text()).toBe('mp3');
  });

  it('revalidates the voice manifest online and uses the kept copy offline', async () => {
    let version = 1;
    network.set(key('/voice/manifest.json'), () => served(`{"v":${version}}`));
    await dispatchFetch(requestFor('/voice/manifest.json', { cache: 'no-cache' }));
    version = 2;
    expect(await (await dispatchFetch(requestFor('/voice/manifest.json', { cache: 'no-cache' })))!.text()).toBe('{"v":2}');
    online = false;
    expect(await (await dispatchFetch(requestFor('/voice/manifest.json', { cache: 'no-cache' })))!.text()).toBe('{"v":2}');
  });

  it('never stores error responses', async () => {
    expect((await dispatchFetch(requestFor('/voice/sarah/missing.mp3')))!.status).toBe(404);
    expect((await dispatchFetch(requestFor('/assets/Old-Gone.js')))!.status).toBe(404);
    expect(cached(FILES)).toEqual([]);
    expect(cached(SHELL)).not.toContain('/assets/Old-Gone.js');
    expect(isCacheable(served('x', 206))).toBe(false);
    expect(isCacheable(served('x', 200, { 'Cache-Control': 'no-store' }))).toBe(false);
    expect(isCacheable(new Response('x'))).toBe(false); // not a same-origin network response
  });

  it('leaves writes, other origins, the hosted functions, analytics and the models to the browser', async () => {
    for (const request of [
      requestFor('/assets/index-New.js', { method: 'POST' }),
      requestFor('https://identitytoolkit.googleapis.com/v1/accounts:lookup'),
      requestFor('/api/coach'),
      requestFor('/api/tts', { mode: 'navigate' }),
      requestFor('/_vercel/insights/script.js'),
      requestFor('/models/pose_landmarker_full.task'),
      requestFor('/voice/sarah/trunk_steady.mp3', { headers: { Range: 'bytes=0-' } }),
    ]) {
      expect(await dispatchFetch(request), request.url).toBeUndefined();
    }
    expect(scope.fetch).not.toHaveBeenCalledWith(expect.objectContaining({ url: `${ORIGIN}/api/coach` }));
  });
});

describe('taking over from an older version', () => {
  const activate = (entry: unknown) => ({ type: ACTIVATE_MESSAGE, entry });

  it('happens when a page of this build is the only window', async () => {
    await message(activate('/assets/index-New.js'), { id: 'tab-1' });
    expect(scope.skipWaiting).toHaveBeenCalledOnce();
  });

  it('waits while another window is open, for a page of another build, or for anything else', async () => {
    windows = [{ id: 'tab-1' }, { id: 'tab-2' }];
    await message(activate('/assets/index-New.js'), { id: 'tab-1' });
    windows = [{ id: 'tab-1' }];
    await message(activate('/assets/index-Old.js'), { id: 'tab-1' });
    await message(activate('https://evil.example/assets/index-New.js'), { id: 'tab-1' });
    await message(activate('/assets/index-New.js'), { id: 'tab-9' });
    await message(activate('/assets/index-New.js'), null);
    await message(activate(42), { id: 'tab-1' });
    await message({ type: 'SKIP_WAITING' }, { id: 'tab-1' });
    await message('mg-sw:activate', { id: 'tab-1' });
    expect(scope.skipWaiting).not.toHaveBeenCalled();
  });
});
