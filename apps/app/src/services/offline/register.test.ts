/** p16-offline: when the service worker is registered, how a waiting new version is asked to take over, and status. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canWorkOffline, currentEnvironment, isOfflineReady, offerTakeover, registerServiceWorker, shouldRegisterServiceWorker, useOfflineReady } from '.';

const PROD = { production: true, secureContext: true, supported: true };
const ENTRY = '/assets/index-AbC123.js';
const ACTIVATE = { type: 'mg-sw:activate', entry: ENTRY };

type FakeWorker = ServiceWorker & { state: ServiceWorkerState; postMessage: ReturnType<typeof vi.fn> };
type FakeRegistration = ServiceWorkerRegistration & { waiting: ServiceWorker | null; installing: ServiceWorker | null };
type FakeDocument = Document & { readyState: DocumentReadyState; visibilityState: DocumentVisibilityState };

const worker = (state: ServiceWorkerState): FakeWorker => Object.assign(new EventTarget(), { state, postMessage: vi.fn() }) as unknown as FakeWorker;
const registrationWith = (waiting: ServiceWorker | null = null): FakeRegistration =>
  Object.assign(new EventTarget(), { waiting, installing: null }) as unknown as FakeRegistration;
const documentIn = (readyState: DocumentReadyState): FakeDocument =>
  Object.assign(new EventTarget(), { readyState, visibilityState: 'visible' }) as unknown as FakeDocument;
const windowWith = (doc: FakeDocument): Window => Object.assign(new EventTarget(), { document: doc, navigator: {} }) as unknown as Window;

function stubServiceWorkers(value: Partial<ServiceWorkerContainer> | undefined) {
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value });
}

afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  vi.restoreAllMocks();
});

describe('registration guard', () => {
  it('registers only in production builds, in secure contexts, in browsers with service workers', () => {
    expect(shouldRegisterServiceWorker(PROD)).toBe(true);
    expect(shouldRegisterServiceWorker({ ...PROD, production: false })).toBe(false);
    expect(shouldRegisterServiceWorker({ ...PROD, secureContext: false })).toBe(false);
    expect(shouldRegisterServiceWorker({ ...PROD, supported: false })).toBe(false);
  });

  it('never registers on the Vite dev server or in tests (import.meta.env.PROD is false there)', async () => {
    const register = vi.fn();
    stubServiceWorkers({ register } as Partial<ServiceWorkerContainer>);
    expect(currentEnvironment().production).toBe(false);
    expect(canWorkOffline()).toBe(false);
    expect(await registerServiceWorker()).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });

  it('registers /sw.js for the whole app once the page has loaded', async () => {
    const registration = registrationWith();
    const register = vi.fn(async () => registration);
    const doc = documentIn('interactive');
    const win = windowWith(doc);
    const pending = registerServiceWorker({ env: PROD, container: { register }, entry: ENTRY, win });
    await Promise.resolve();
    expect(register).not.toHaveBeenCalled();
    doc.readyState = 'complete';
    win.dispatchEvent(new Event('load'));
    expect(await pending).toBe(registration);
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });
  });

  it('never throws: the app keeps working without the worker', async () => {
    const register = vi.fn(async () => {
      throw new DOMException('Failed to register a ServiceWorker', 'SecurityError');
    });
    await expect(registerServiceWorker({ env: PROD, container: { register }, entry: ENTRY, win: windowWith(documentIn('complete')) })).resolves.toBeNull();
  });
});

describe('a new version', () => {
  it('waiting at start-up is asked to take over for this build', async () => {
    const waiting = worker('installed');
    const register = vi.fn(async () => registrationWith(waiting));
    await registerServiceWorker({ env: PROD, container: { register }, entry: ENTRY, win: windowWith(documentIn('complete')) });
    expect(waiting.postMessage).toHaveBeenCalledWith(ACTIVATE);
  });

  it('is asked once it has finished installing, and again when the tab comes back into view', () => {
    const registration = registrationWith();
    const doc = documentIn('complete');
    offerTakeover(registration, ENTRY, doc);

    const installing = worker('installing');
    registration.installing = installing;
    registration.dispatchEvent(new Event('updatefound'));
    installing.dispatchEvent(new Event('statechange'));
    expect(installing.postMessage).not.toHaveBeenCalled();
    installing.state = 'installed';
    installing.dispatchEvent(new Event('statechange'));
    expect(installing.postMessage).toHaveBeenCalledWith(ACTIVATE);

    registration.waiting = installing;
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(installing.postMessage).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(installing.postMessage).toHaveBeenCalledTimes(2);
  });

  it('that disappeared in the meantime is not an error', () => {
    const gone = worker('redundant');
    gone.postMessage.mockImplementation(() => {
      throw new DOMException('gone', 'InvalidStateError');
    });
    expect(() => offerTakeover(registrationWith(gone), ENTRY, documentIn('complete'))).not.toThrow();
  });
});

describe('offline status', () => {
  it('is ready only while a service worker controls the page, and follows controller changes', () => {
    expect(isOfflineReady()).toBe(false); // no service workers in this environment
    const workers = Object.assign(new EventTarget(), { controller: null as ServiceWorker | null });
    stubServiceWorkers(workers as unknown as ServiceWorkerContainer);
    const { result } = renderHook(() => useOfflineReady());
    expect(result.current).toBe(false);
    act(() => {
      workers.controller = worker('activated');
      workers.dispatchEvent(new Event('controllerchange'));
    });
    expect(result.current).toBe(true);
    expect(isOfflineReady()).toBe(true);
  });
});
