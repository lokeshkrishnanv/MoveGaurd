/** getUserMedia video constraints with fallbacks for cameras that reject the ideal settings (pure). */
import type { CameraFacing, CameraStartOptions } from './types';

/** 0: 1280×720 at 30 fps (ideal), 1: 640×480, 2: any video from the chosen camera. */
export const CONSTRAINT_LEVELS = 3;

export function buildVideoConstraints(options: CameraStartOptions, level: number): MediaTrackConstraints | true {
  const target: MediaTrackConstraints = {};
  if (options.deviceId) target.deviceId = { exact: options.deviceId };
  else if (options.facing) target.facingMode = { ideal: options.facing };
  if (level <= 0) {
    return { ...target, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  }
  if (level === 1) return { ...target, width: { ideal: 640 }, height: { ideal: 480 } };
  return Object.keys(target).length ? target : true;
}

/** Phones and tablets: prefer the rear camera (full-body framing from a propped phone). */
export function isProbablyMobile(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> | undefined = globalThis.navigator): boolean {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS reports a desktop Safari UA but has touch points.
  return /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
}

export function defaultFacing(): CameraFacing {
  return isProbablyMobile() ? 'environment' : 'user';
}

/** Best guess of the facing direction from track settings or the device label. */
export function facingFromTrack(settings: MediaTrackSettings, label: string): CameraFacing | null {
  const mode = settings.facingMode;
  if (mode === 'user' || mode === 'environment') return mode;
  if (/back|rear|environment/i.test(label)) return 'environment';
  if (/front|user|face/i.test(label)) return 'user';
  return null;
}
