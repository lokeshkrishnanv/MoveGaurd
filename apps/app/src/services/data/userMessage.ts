/**
 * User-safe text for anything thrown by a repository or auth call. Only messages from MoveGuard's own error types
 * (which are written for people) are shown; anything else gets the fallback, so raw internals never reach the UI.
 */
import { AuthError } from '../auth/types';
import { DeviceDataBlockedError } from './deviceData';
import { ApiError, NotSupportedError, OfflineError } from './types';

export const GENERIC_ERROR = 'Something went wrong. Please try again.';

export function userMessage(err: unknown, fallback: string = GENERIC_ERROR): string {
  if (
    err instanceof ApiError ||
    err instanceof OfflineError ||
    err instanceof NotSupportedError ||
    err instanceof AuthError ||
    err instanceof DeviceDataBlockedError
  ) {
    return err.message || fallback;
  }
  return fallback;
}
