/**
 * Whether MoveGuard can open its pages without a connection right now: a service worker controls this page, so the
 * app shell and the code of every page are stored on this device. False during the first visit until the worker has
 * finished storing them, and always in builds or browsers without service workers.
 */
import { useSyncExternalStore } from 'react';

function container(): ServiceWorkerContainer | undefined {
  return typeof navigator !== 'undefined' ? (navigator.serviceWorker ?? undefined) : undefined;
}

export function isOfflineReady(): boolean {
  return container()?.controller != null;
}

function subscribe(onChange: () => void): () => void {
  const workers = container();
  workers?.addEventListener('controllerchange', onChange);
  return () => workers?.removeEventListener('controllerchange', onChange);
}

export function useOfflineReady(): boolean {
  return useSyncExternalStore(subscribe, isOfflineReady, () => false);
}
