/** p16-offline: how the service worker answers each kind of request (pure decision). */
import { describe, expect, it } from 'vitest';
import { routeRequest, type RouteRequest } from './routing';

const ORIGIN = 'https://moveguard-app.vercel.app';
const context = { origin: ORIGIN, precached: new Set(['/index.html', '/theme-init.js', '/site.webmanifest', '/assets/index-AbC123.js']) };

function route(path: string, overrides: Partial<RouteRequest> = {}) {
  return routeRequest({ method: 'GET', url: path.startsWith('http') ? path : `${ORIGIN}${path}`, mode: 'cors', cache: 'default', ...overrides }, context);
}

describe('service worker routing', () => {
  it('answers page loads network first, with the cached shell as the offline fallback', () => {
    for (const path of ['/', '/dashboard', '/exercises', '/assess/squat', '/results/abc', '/this-does-not-exist', '/sw.js']) {
      expect(route(path, { mode: 'navigate' }), path).toBe('navigation');
    }
    expect(route('/dashboard', { mode: 'navigate', cache: 'reload' })).toBe('navigation');
  });

  it('serves build files from the precache first', () => {
    expect(route('/assets/index-AbC123.js')).toBe('shell');
    expect(route('/assets/ProgressPage-Xy9.js')).toBe('shell'); // hashed, even when not precached by this build
    expect(route('/assets/atkinson-latin-400.woff2')).toBe('shell');
    expect(route('/theme-init.js')).toBe('shell');
    expect(route('/site.webmanifest')).toBe('shell');
  });

  it('keeps the MediaPipe runtime and the voice cues on first use', () => {
    expect(route('/mediapipe/wasm/vision_wasm_internal.wasm')).toBe('files');
    expect(route('/mediapipe/wasm/vision_wasm_internal.js', { mode: 'no-cors' })).toBe('files');
    expect(route('/voice/sarah/trunk_steady.mp3')).toBe('files');
    // The voice manifest asks to revalidate: fresh online, the kept copy offline.
    expect(route('/voice/manifest.json', { cache: 'no-cache' })).toBe('files-revalidate');
    expect(route('/voice/manifest.json', { cache: 'reload' })).toBe('files-revalidate');
    expect(route('/voice/manifest.json', { cache: 'no-store' })).toBe('network');
  });

  it('never handles the hosted functions or Vercel analytics, not even page loads', () => {
    for (const path of ['/api/coach', '/api/tts', '/api', '/_vercel/insights/script.js', '/_vercel/insights/view']) {
      expect(route(path), path).toBe('network');
      expect(route(path, { mode: 'navigate' }), path).toBe('network');
    }
    expect(route('/apiary', { mode: 'navigate' })).toBe('navigation');
  });

  it('never handles writes, other origins, range requests or files it does not keep', () => {
    expect(route('/assets/index-AbC123.js', { method: 'POST' })).toBe('network');
    expect(route('/dashboard', { method: 'POST', mode: 'navigate' })).toBe('network');
    expect(route('/assets/index-AbC123.js', { method: 'HEAD' })).toBe('network');
    expect(route('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword')).toBe('network');
    expect(route('https://api.example.com/v1/assessments', { mode: 'navigate' })).toBe('network');
    expect(route('http://moveguard-app.vercel.app/assets/index-AbC123.js')).toBe('network'); // other scheme, other origin
    expect(route('/voice/sarah/trunk_steady.mp3', { range: true })).toBe('network');
    // The pose models are kept by services/pose/model.ts in its own cache.
    expect(route('/models/pose_landmarker_full.task')).toBe('network');
    expect(route('/og-image.png')).toBe('network');
    expect(route('/sw.js')).toBe('network');
    expect(route('/index.html', { cache: 'only-if-cached', mode: 'no-cors' })).toBe('network');
    expect(route('not a url')).toBe('network');
  });
});
