/**
 * Camera controller: explicit getUserMedia on demand, constraint fallbacks, device listing (after permission),
 * and interruption detection (track ended / muted, active device removed). The page-lifecycle side lives in
 * lifecycle.ts. Our own track.stop() does not fire `ended`, so stop() never reports an interruption.
 */
import { buildVideoConstraints, CONSTRAINT_LEVELS, facingFromTrack } from './constraints';
import { CameraError, mapCameraError } from './errors';
import type { CameraDevice, CameraInfo, CameraInterruptionReason, CameraStartOptions } from './types';

export class CameraController {
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private detachTrack: (() => void) | null = null;
  private interruptionListeners = new Set<(reason: CameraInterruptionReason) => void>();
  private onDeviceChange = (): void => void this.checkDevicePresent();

  get active(): boolean {
    return !!this.track && this.track.readyState === 'live';
  }

  get mediaStream(): MediaStream | null {
    return this.stream;
  }

  onInterruption(listener: (reason: CameraInterruptionReason) => void): () => void {
    this.interruptionListeners.add(listener);
    return () => this.interruptionListeners.delete(listener);
  }

  /** Acquire a camera stream. Retries with simpler constraints when the camera rejects the ideal ones. */
  async start(options: CameraStartOptions): Promise<CameraInfo> {
    this.stop();
    const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') {
      throw new CameraError(mapCameraError(new TypeError('navigator.mediaDevices.getUserMedia is not available')));
    }
    let lastError: unknown = null;
    for (let level = 0; level < CONSTRAINT_LEVELS; level++) {
      try {
        const stream = await md.getUserMedia({ video: buildVideoConstraints(options, level), audio: false });
        return this.adopt(stream);
      } catch (err) {
        lastError = err;
        const info = mapCameraError(err);
        // Only constraint problems are worth retrying with simpler settings.
        if (info.kind !== 'constraints') throw new CameraError(info);
      }
    }
    // A specific device that cannot satisfy anything: try any camera before giving up.
    if (options.deviceId) {
      try {
        return this.adopt(await md.getUserMedia({ video: true, audio: false }));
      } catch (err) {
        lastError = err;
      }
    }
    throw new CameraError(mapCameraError(lastError));
  }

  private adopt(stream: MediaStream): CameraInfo {
    const track = stream.getVideoTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      throw new CameraError({ kind: 'no_camera', name: 'NoVideoTrack', detail: 'The stream has no video track' });
    }
    this.stream = stream;
    this.track = track;
    const onEnded = (): void => this.emit('camera_ended');
    const onMute = (): void => {
      // A muted track delivers no frames (OS or another app took the camera, incoming call).
      if (track.muted) this.emit('camera_muted');
    };
    track.addEventListener('ended', onEnded);
    track.addEventListener('mute', onMute);
    navigator.mediaDevices.addEventListener?.('devicechange', this.onDeviceChange);
    this.detachTrack = () => {
      track.removeEventListener('ended', onEnded);
      track.removeEventListener('mute', onMute);
      navigator.mediaDevices?.removeEventListener?.('devicechange', this.onDeviceChange);
    };
    return this.info();
  }

  info(): CameraInfo {
    const track = this.track;
    const settings: MediaTrackSettings = track && typeof track.getSettings === 'function' ? track.getSettings() : {};
    const label = track?.label ?? '';
    const facing = facingFromTrack(settings, label);
    return {
      deviceId: settings.deviceId ?? null,
      label,
      facing,
      width: settings.width ?? 0,
      height: settings.height ?? 0,
      frameRate: typeof settings.frameRate === 'number' ? Math.round(settings.frameRate) : null,
      // Desktop webcams rarely report facingMode: treat unknown cameras as user-facing (mirrored preview).
      mirrored: facing !== 'environment',
    };
  }

  /** Cameras on this device (labels are only available after permission). */
  async listDevices(): Promise<CameraDevice[]> {
    const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!md || typeof md.enumerateDevices !== 'function') return [];
    try {
      const devices = await md.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'videoinput' && d.deviceId)
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}`, facing: facingFromTrack({}, d.label) }));
    } catch {
      return [];
    }
  }

  private async checkDevicePresent(): Promise<void> {
    const track = this.track;
    if (!track) return;
    const id = track.getSettings?.().deviceId;
    if (!id) {
      if (track.readyState !== 'live') this.emit('device_removed');
      return;
    }
    const devices = await this.listDevices();
    if (this.track === track && !devices.some((d) => d.deviceId === id)) this.emit('device_removed');
  }

  private emit(reason: CameraInterruptionReason): void {
    for (const l of [...this.interruptionListeners]) l(reason);
  }

  /** Stop every track. Safe to call repeatedly. */
  stop(): void {
    this.detachTrack?.();
    this.detachTrack = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.track = null;
  }
}
