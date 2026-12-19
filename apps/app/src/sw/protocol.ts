/**
 * Names shared by the service worker (src/sw) and the page that registers it (services/offline). Free of DOM, worker
 * and Node APIs, so the worker bundle, the app bundle, the Vite plugin and the tests can all import it.
 */

/** Built unhashed at the site root, so its scope is the whole app. Hosts send it with Cache-Control: no-cache. */
export const SERVICE_WORKER_URL = '/sw.js';

/**
 * Every Cache Storage cache the worker owns starts with this prefix, and the worker deletes only caches with it.
 * Other caches, such as the pose models' `mg-pose-models-v1` (services/pose/model.ts), are never touched.
 */
export const CACHE_PREFIX = 'mg-sw-';

/** Page to waiting worker: "I run your build and I am the only MoveGuard window, so you may take over now." */
export const ACTIVATE_MESSAGE = 'mg-sw:activate';

export interface ActivateMessage {
  type: typeof ACTIVATE_MESSAGE;
  /** Site path of a script of the page's own build (its entry chunk), e.g. /assets/index-AbC123.js. */
  entry: string;
}
