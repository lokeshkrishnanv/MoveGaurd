import { OfflineIndicator } from '@moveguard/ui';
import { useAuth } from '../../services/auth';

/**
 * What still works offline in device-only mode, said plainly. There is no service worker: pages whose code was never
 * downloaded cannot open, and the AI coach and online voices need the network.
 */
export const LOCAL_OFFLINE_MESSAGE =
  'You are offline. Your saved data and the pages you have already opened still work. Other pages and the AI coach need a connection.';

/**
 * Connection-loss pill for every layout except the camera screen (which stays distraction-free and works offline once
 * the pose model is cached). Cloud mode keeps the default message: most of its pages need the server.
 */
export function OfflineNotice() {
  const auth = useAuth();
  return <OfflineIndicator position="top" offlineMessage={auth.mode === 'local' ? LOCAL_OFFLINE_MESSAGE : undefined} />;
}
