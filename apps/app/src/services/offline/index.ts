/** Offline use of the app: service worker registration (src/sw is the worker itself) and its status for the UI. */
export {
  canWorkOffline,
  currentEnvironment,
  offerTakeover,
  registerServiceWorker,
  shouldRegisterServiceWorker,
  type RegisterOptions,
  type RegistrationEnvironment,
} from './register';
export { isOfflineReady, useOfflineReady } from './status';
