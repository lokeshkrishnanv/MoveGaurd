import { OfflineIndicator } from '@moveguard/ui';
import { useAuth } from '../../services/auth';
import { useOfflineReady } from '../../services/offline';

/**
 * Device-only mode, once the service worker stores the app on this device (after the first visit online): every page
 * opens offline. An assessment also needs the camera model and runtime, which are kept the first time one starts
 * online. The AI coach and Listen always need the network.
 */
export const LOCAL_OFFLINE_READY_MESSAGE =
  'You are offline. Every page and your saved data still work, and so do assessments once you have started one on this device while online. The AI coach and Listen need a connection.';

/**
 * Device-only mode before the app is stored on this device (the first visit, or a browser without service workers):
 * only pages whose code was already downloaded can open.
 */
export const LOCAL_OFFLINE_MESSAGE =
  'You are offline. Your saved data and the pages you have already opened still work. Other pages, the AI coach and Listen need a connection.';

/**
 * Connection-loss pill for every layout except the camera screen (which stays distraction-free and works offline once
 * the pose model is cached). Cloud mode keeps the default message: most of its pages need the server.
 */
export function OfflineNotice() {
  const auth = useAuth();
  const ready = useOfflineReady();
  const local = ready ? LOCAL_OFFLINE_READY_MESSAGE : LOCAL_OFFLINE_MESSAGE;
  return <OfflineIndicator position="top" offlineMessage={auth.mode === 'local' ? local : undefined} />;
}
