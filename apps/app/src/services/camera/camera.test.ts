import { describe, expect, it } from 'vitest';
import { buildVideoConstraints, facingFromTrack, isProbablyMobile } from './constraints';
import { cameraErrorCopy, detectBrowser, mapCameraError } from './errors';
import { computeFrameStats, personBoxFromLandmarks, sampleSize, type PixelData } from './frameStats';

const env = { secureContext: true, hasMediaDevices: true };
const domError = (name: string): Error => Object.assign(new Error(`${name} happened`), { name });

describe('camera error mapping', () => {
  it('maps DOMException names to states', () => {
    expect(mapCameraError(domError('NotAllowedError'), env).kind).toBe('denied');
    expect(mapCameraError(domError('PermissionDeniedError'), env).kind).toBe('denied');
    expect(mapCameraError(domError('NotFoundError'), env).kind).toBe('no_camera');
    expect(mapCameraError(domError('NotReadableError'), env).kind).toBe('in_use');
    expect(mapCameraError(domError('TrackStartError'), env).kind).toBe('in_use');
    expect(mapCameraError(domError('OverconstrainedError'), env).kind).toBe('constraints');
    expect(mapCameraError(domError('SomethingNew'), env).kind).toBe('unknown');
    expect(mapCameraError('weird', env).kind).toBe('unknown');
  });

  it('reports insecure contexts and missing APIs before anything else', () => {
    expect(mapCameraError(domError('NotAllowedError'), { secureContext: false, hasMediaDevices: false }).kind).toBe('insecure');
    expect(mapCameraError(new TypeError('x'), { secureContext: true, hasMediaDevices: false }).kind).toBe('unsupported');
  });

  it('keeps the technical detail short and gives per-browser fixes', () => {
    const info = mapCameraError(Object.assign(new Error('x'.repeat(1000)), { name: 'NotAllowedError' }), env);
    expect(info.detail.length).toBeLessThanOrEqual(300);
    expect(detectBrowser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/158.0 Safari/537.36')).toBe('chrome');
    expect(detectBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1')).toBe('ios');
    expect(detectBrowser('Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('firefox');
    const copy = cameraErrorCopy('denied', 'firefox');
    expect(copy.retry).toBe(true);
    expect(copy.steps.join(' ')).toMatch(/Blocked/);
    expect(cameraErrorCopy('insecure').retry).toBe(false);
  });
});

describe('camera constraints', () => {
  it('asks for 1280×720 at 30 fps first, then simpler settings', () => {
    expect(buildVideoConstraints({ facing: 'environment' }, 0)).toEqual({
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    });
    expect(buildVideoConstraints({ deviceId: 'cam-2' }, 1)).toEqual({ deviceId: { exact: 'cam-2' }, width: { ideal: 640 }, height: { ideal: 480 } });
    expect(buildVideoConstraints({}, 2)).toBe(true);
  });

  it('detects phones and camera facing', () => {
    expect(isProbablyMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile', maxTouchPoints: 5 })).toBe(true);
    expect(isProbablyMobile({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 })).toBe(false);
    expect(facingFromTrack({ facingMode: 'environment' }, '')).toBe('environment');
    expect(facingFromTrack({}, 'Back Camera')).toBe('environment');
    expect(facingFromTrack({}, 'Integrated Webcam')).toBeNull();
  });
});

/** Synthetic RGBA frame: uniform grey `bg`, with a box of grey `fg` (normalised coordinates). */
function frame(w: number, h: number, bg: number, fg?: { x0: number; y0: number; x1: number; y1: number; v: number }): PixelData {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = fg && x >= fg.x0 * w && x < fg.x1 * w && y >= fg.y0 * h && y < fg.y1 * h;
      const v = inside ? fg.v : bg;
      const o = (y * w + x) * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('frame statistics', () => {
  it('computes mean luma and spread', () => {
    const { stats } = computeFrameStats(frame(64, 36, 100), 0, null, null);
    expect(stats.meanLuma).toBeCloseTo(100, 3);
    expect(stats.lumaStd).toBeCloseTo(0, 3);
    expect(stats.backgroundMotion).toBeUndefined();
  });

  it('separates person-box luma from background luma (backlight)', () => {
    const box = { x0: 0.25, y0: 0, x1: 0.75, y1: 1 };
    const { stats } = computeFrameStats(frame(64, 36, 220, { ...box, v: 60 }), 0, box, null);
    expect(stats.personLuma).toBeCloseTo(60, 0);
    expect(stats.backgroundLuma).toBeCloseTo(220, 0);
    expect(stats.lumaStd).toBeGreaterThan(50);
  });

  it('measures background motion outside the person box only', () => {
    const box = { x0: 0.25, y0: 0, x1: 0.75, y1: 1 };
    const first = computeFrameStats(frame(64, 36, 100, { ...box, v: 50 }), 0, box, null);
    // the person changes completely, the background does not: no camera motion
    const still = computeFrameStats(frame(64, 36, 100, { ...box, v: 200 }), 250, box, first.gray);
    expect(still.stats.backgroundMotion).toBeCloseTo(0, 5);
    // the whole background brightens by 30: the camera (or scene) moved
    const moved = computeFrameStats(frame(64, 36, 130, { ...box, v: 200 }), 500, box, still.gray);
    expect(moved.stats.backgroundMotion).toBeCloseTo(30, 0);
  });

  it('derives a padded person box from usable landmarks', () => {
    const lms = Array.from({ length: 33 }, (_, i) => ({ x: 0.4 + (i % 2) * 0.2, y: 0.1 + (i / 33) * 0.8, z: 0, visibility: 0.9 }));
    const box = personBoxFromLandmarks(lms)!;
    expect(box.x0).toBeLessThan(0.4);
    expect(box.x1).toBeGreaterThan(0.6);
    expect(box.y1).toBeLessThanOrEqual(1);
    expect(personBoxFromLandmarks(lms.map((l) => ({ ...l, visibility: 0.1 })))).toBeNull();
  });

  it('keeps the frame aspect ratio in the 64 px sample', () => {
    expect(sampleSize(1280, 720)).toEqual({ width: 64, height: 36 });
    expect(sampleSize(720, 1280)).toEqual({ width: 36, height: 64 });
    expect(sampleSize(640, 480)).toEqual({ width: 64, height: 48 });
  });
});
