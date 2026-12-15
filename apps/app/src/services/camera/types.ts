/** Camera service contracts (owned by app-capture). Video stays on the device; nothing here records or uploads it. */

export type CameraFacing = 'user' | 'environment';

export type CameraErrorKind =
  | 'denied'
  | 'no_camera'
  | 'in_use'
  | 'constraints'
  | 'insecure'
  | 'unsupported'
  | 'unknown';

export interface CameraErrorInfo {
  kind: CameraErrorKind;
  /** DOMException name or error class, for the "technical details" disclosure */
  name: string;
  /** short technical message (never shown as the main copy) */
  detail: string;
}

export interface CameraDevice {
  deviceId: string;
  /** empty before permission is granted; we only enumerate after permission */
  label: string;
  facing: CameraFacing | null;
}

export interface CameraInfo {
  deviceId: string | null;
  label: string;
  facing: CameraFacing | null;
  width: number;
  height: number;
  /** frame rate reported by the track settings (ideal constraints are not guarantees) */
  frameRate: number | null;
  /** true only for user-facing cameras (preview and overlay drawing only; landmarks stay raw) */
  mirrored: boolean;
}

export type CameraInterruptionReason = 'camera_ended' | 'camera_muted' | 'device_removed';

export interface CameraStartOptions {
  deviceId?: string | null;
  facing?: CameraFacing;
}
