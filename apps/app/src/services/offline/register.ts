/**
 * Registers the service worker (src/sw) that lets MoveGuard reopen and change pages offline after its first visit.
 * Only in production builds (never on the Vite dev server, whose modules are not files the worker could keep), in
 * secure contexts (HTTPS or localhost) and in browsers that support service workers. Never throws: without the
 * worker the app works exactly as before.
 */
import { ACTIVATE_MESSAGE, SERVICE_WORKER_URL, type ActivateMessage } from '../../sw/protocol';

export interface RegistrationEnvironment {
  /** import.meta.env.PROD: false on the Vite dev server and in tests. */
  production: boolean;
  /** window.isSecureContext: service workers need HTTPS or localhost. */
  secureContext: boolean;
  /** Whether navigator.serviceWorker exists: it does not in some private windows and older browsers. */
  supported: boolean;
}

export function shouldRegisterServiceWorker(env: RegistrationEnvironment): boolean {
  return env.production && env.secureContext && env.supported;
}

export function currentEnvironment(): RegistrationEnvironment {
  return {
    production: import.meta.env.PROD === true,
    secureContext: typeof window !== 'undefined' && window.isSecureContext === true,
    supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker != null,
  };
}

/** Whether this browser and build can keep MoveGuard on the device for offline use at all. */
export function canWorkOffline(): boolean {
  return shouldRegisterServiceWorker(currentEnvironment());
}

/** Site path of the script this module was bundled into: a file of this build, listed in its worker's manifest. */
function ownBuildEntry(): string {
  return new URL(import.meta.url).pathname;
}

/** Resolves once the page has loaded, so the worker's downloads never compete with the first paint. */
function whenLoaded(win: Window): Promise<void> {
  if (win.document.readyState === 'complete') return Promise.resolve();
  return new Promise((resolve) => win.addEventListener('load', () => resolve(), { once: true }));
}

/**
 * A new version installs in the background and then waits; it never takes over on its own, so files never change
 * under a running page. This page asks it to take over when this page already runs that version (it came from the
 * network): the worker agrees only when the entry is in its own manifest and this is the app's only window.
 * Otherwise it takes over once every MoveGuard tab has been closed.
 */
export function offerTakeover(registration: ServiceWorkerRegistration, entry: string, doc: Document): void {
  const ask = (worker: ServiceWorker | null): void => {
    if (!worker) return;
    const message: ActivateMessage = { type: ACTIVATE_MESSAGE, entry };
    try {
      worker.postMessage(message);
    } catch {
      // A worker that was replaced in the meantime: nothing to ask.
    }
  };
  ask(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') ask(worker);
    });
  });
  // Another MoveGuard tab may have been closed while this one was in the background.
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') ask(registration.waiting);
  });
}

export interface RegisterOptions {
  /** Defaults to the real environment (currentEnvironment). */
  env?: RegistrationEnvironment;
  /** Defaults to navigator.serviceWorker. */
  container?: Pick<ServiceWorkerContainer, 'register'>;
  /** Site path of a script of this build. Defaults to the script this module was bundled into. */
  entry?: string;
  /** Window whose load and visibility events are used. Defaults to the page's own. */
  win?: Window;
}

export async function registerServiceWorker(options: RegisterOptions = {}): Promise<ServiceWorkerRegistration | null> {
  if (!shouldRegisterServiceWorker(options.env ?? currentEnvironment())) return null;
  try {
    const win = options.win ?? window;
    const container = options.container ?? win.navigator.serviceWorker;
    await whenLoaded(win);
    // updateViaCache 'none': every update check fetches /sw.js from the network (hosts also send it no-cache).
    const registration = await container.register(SERVICE_WORKER_URL, { scope: '/', updateViaCache: 'none' });
    offerTakeover(registration, options.entry ?? ownBuildEntry(), win.document);
    return registration;
  } catch {
    // Offline use is an extra: the app keeps working online without it.
    return null;
  }
}
