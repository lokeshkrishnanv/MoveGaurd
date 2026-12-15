/**
 * Live network status from `navigator.onLine` and the window `online`/`offline` events. `navigator.onLine` can only
 * prove the device is offline (true may still mean a captive portal or a dead route), so treat `true` as "probably
 * online" and keep handling request failures. Without `navigator` (tests, server) it reports online.
 */
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** Current status without React (true unless the browser reports it is offline). */
export function getOnlineStatus(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/** True while the browser reports a network connection; re-renders when it changes. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getOnlineStatus, () => true);
}
