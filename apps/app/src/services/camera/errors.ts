/**
 * Maps getUserMedia failures to user-facing states with concrete fixes (pure; unit-tested).
 * DOMException names per the Media Capture spec plus legacy Chrome/Firefox names.
 */
import type { CameraErrorInfo, CameraErrorKind } from './types';

export class CameraError extends Error {
  constructor(public readonly info: CameraErrorInfo) {
    super(info.detail || info.kind);
    this.name = 'CameraError';
  }
}

interface ErrorEnv {
  secureContext: boolean;
  hasMediaDevices: boolean;
}

function defaultEnv(): ErrorEnv {
  const secureContext = typeof window === 'undefined' ? true : window.isSecureContext !== false;
  const hasMediaDevices =
    typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  return { secureContext, hasMediaDevices };
}

/** Classify any thrown value from getUserMedia (or a missing API) into a camera error kind. */
export function mapCameraError(err: unknown, env: ErrorEnv = defaultEnv()): CameraErrorInfo {
  if (err instanceof CameraError) return err.info;
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : 'Error';
  const detail = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const make = (kind: CameraErrorKind): CameraErrorInfo => ({ kind, name, detail: detail.slice(0, 300) });

  if (!env.secureContext) return make('insecure');
  if (!env.hasMediaDevices) return make('unsupported');
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return make('denied');
    case 'SecurityError':
      // Thrown when camera use is disabled by policy (Permissions-Policy, enterprise settings) or an insecure frame.
      return make(env.secureContext ? 'denied' : 'insecure');
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return make('no_camera');
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return make('in_use');
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return make('constraints');
    case 'TypeError':
      return make('unsupported');
    default:
      return make('unknown');
  }
}

export type BrowserFamily = 'chrome' | 'edge' | 'firefox' | 'safari' | 'ios' | 'android' | 'other';

export function detectBrowser(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): BrowserFamily {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

/** How to re-enable a blocked camera, per browser. */
export function reenableSteps(browser: BrowserFamily): string[] {
  switch (browser) {
    case 'chrome':
    case 'edge':
      return [
        'Select the camera or site settings icon at the left of the address bar.',
        'Set Camera to Allow, then select Try again.',
      ];
    case 'firefox':
      return [
        'Select the camera or permissions icon at the left of the address bar.',
        'Clear the "Blocked" camera permission, then select Try again and choose Allow.',
      ];
    case 'safari':
      return ['Open Safari > Settings for this website.', 'Set Camera to Allow, then select Try again.'];
    case 'ios':
      return [
        'Open the Settings app > Safari (or your browser) > Camera and choose Allow or Ask.',
        'Come back to this page and select Try again.',
      ];
    case 'android':
      return [
        'Tap the settings icon next to the address bar, then Permissions.',
        'Set Camera to Allow, then tap Try again.',
      ];
    default:
      return ['Open your browser’s site settings for this page.', 'Allow the camera, then select Try again.'];
  }
}

export interface CameraErrorCopy {
  title: string;
  body: string;
  steps: string[];
  /** whether "Try again" makes sense */
  retry: boolean;
}

export function cameraErrorCopy(kind: CameraErrorKind, browser: BrowserFamily = detectBrowser()): CameraErrorCopy {
  switch (kind) {
    case 'denied':
      return {
        title: 'Camera access is blocked',
        body: 'MoveGuard needs the camera to track your movement. Nothing is recorded or uploaded.',
        steps: reenableSteps(browser),
        retry: true,
      };
    case 'no_camera':
      return {
        title: 'No camera found',
        body: 'We could not find a camera on this device.',
        steps: ['Connect a camera, or open MoveGuard on a phone or laptop with a camera.', 'Then select Try again.'],
        retry: true,
      };
    case 'in_use':
      return {
        title: 'The camera is busy',
        body: 'Another app or browser tab seems to be using the camera.',
        steps: ['Close video calls, other camera apps or other tabs that use the camera.', 'Then select Try again.'],
        retry: true,
      };
    case 'constraints':
      return {
        title: 'This camera could not start',
        body: 'The camera did not accept any of the video settings we tried.',
        steps: ['Try another camera if you have one, or restart the browser.', 'Then select Try again.'],
        retry: true,
      };
    case 'insecure':
      return {
        title: 'The camera needs a secure connection',
        body: 'Browsers only allow the camera on pages served over HTTPS.',
        steps: ['Open MoveGuard from its https:// address, then try again.'],
        retry: false,
      };
    case 'unsupported':
      return {
        title: 'This browser cannot use the camera',
        body: 'Camera access is not available in this browser.',
        steps: ['Use a recent version of Chrome, Edge, Firefox or Safari.'],
        retry: false,
      };
    default:
      return {
        title: 'The camera could not start',
        body: 'Something went wrong while starting the camera.',
        steps: ['Check that no other app is using the camera, then select Try again.', 'If it keeps failing, restart the browser.'],
        retry: true,
      };
  }
}
