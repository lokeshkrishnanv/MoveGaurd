/**
 * The parts of the service worker global scope that worker.ts uses. The app's TypeScript program is built with the
 * DOM library, and adding the WebWorker library would clash with it, so these few types are declared here instead.
 * The real `self` of a service worker satisfies them; the tests pass a stand-in.
 */

export interface SwExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

export interface SwFetchEvent extends SwExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}

export interface SwMessageEvent extends SwExtendableEvent {
  readonly data: unknown;
  /** The sending window client (with its `id`), or another worker or port. */
  readonly source: unknown;
}

export interface SwClient {
  readonly id: string;
}

export interface SwClients {
  matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly SwClient[]>;
  claim(): Promise<void>;
}

export interface SwScope {
  readonly location: { readonly origin: string };
  readonly caches: CacheStorage;
  readonly clients: SwClients;
  /** Only whether a newer worker is on its way is read. */
  readonly registration: { readonly installing: unknown; readonly waiting: unknown };
  fetch(input: Request | string): Promise<Response>;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}
