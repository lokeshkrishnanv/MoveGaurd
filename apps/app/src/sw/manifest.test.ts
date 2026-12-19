// @vitest-environment node
/**
 * p16-offline: the "inject manifest" build step. Which files of a build are precached, how the manifest replaces its
 * placeholder, and a real bundle of src/sw/sw.ts written into a sample build, then run as a classic worker script.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { injectManifest, MANIFEST_PLACEHOLDER, selectPrecache, type ServiceWorkerManifest } from './manifest';
import { writeServiceWorker, type ServiceWorkerOutput } from './vitePlugin';

const SAMPLE: ServiceWorkerManifest = { version: 'v1', filesVersion: 'f1', shell: '/index.html', precache: ['/index.html'] };

describe('precache selection', () => {
  it('takes the shell, every hashed chunk and font, and the root files the page uses', () => {
    const files = [
      'index.html',
      '404.html',
      'theme-init.js',
      'favicon.svg',
      'favicon-32.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'site.webmanifest',
      'og-image.png',
      'sw.js',
      'assets/index-AbC123.js',
      'assets/index-Def456.css',
      'assets/LibraryPage-Gh789.js',
      'assets/atkinson-latin-400-normal-Xy.woff2',
      'assets/index-AbC123.js.map',
      'mediapipe/wasm/vision_wasm_internal.wasm',
      'mediapipe/wasm/vision_wasm_internal.js',
      'models/pose_landmarker_full.task',
      'voice/manifest.json',
      'voice/sarah/trunk_steady.mp3',
      '.env.local',
      'assets/.hidden.js',
      'nested/other.js',
    ];
    expect(selectPrecache(files)).toEqual([
      '/404.html',
      '/apple-touch-icon.png',
      '/assets/LibraryPage-Gh789.js',
      '/assets/atkinson-latin-400-normal-Xy.woff2',
      '/assets/index-AbC123.js',
      '/assets/index-Def456.css',
      '/favicon-32.png',
      '/favicon.svg',
      '/icon-192.png',
      '/icon-512.png',
      '/index.html',
      '/site.webmanifest',
      '/theme-init.js',
    ]);
  });

  it('accepts Windows separators and ignores empty or odd paths', () => {
    expect(selectPrecache(['assets\\index-A.js', './index.html', '', 'assets/', 'assets//x.js'])).toEqual(['/assets/index-A.js', '/index.html']);
  });
});

describe('manifest injection', () => {
  it('replaces the placeholder with the manifest', () => {
    const code = `(function(){start(globalThis,${MANIFEST_PLACEHOLDER})})();`;
    const injected = injectManifest(code, SAMPLE);
    expect(injected).toBe(`(function(){start(globalThis,${JSON.stringify(SAMPLE)})})();`);
    expect(injected).not.toContain(MANIFEST_PLACEHOLDER);
  });

  it('refuses code without the placeholder or with more than one', () => {
    expect(() => injectManifest('start()', SAMPLE)).toThrow(/exactly once \(found 0\)/);
    expect(() => injectManifest(`a(${MANIFEST_PLACEHOLDER});b(${MANIFEST_PLACEHOLDER})`, SAMPLE)).toThrow(/found 2/);
  });
});

describe('sw.js built into a sample build', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const entry = fileURLToPath(new URL('./sw.ts', import.meta.url));
  let dir: string;
  let first: ServiceWorkerOutput;
  let code: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-sw-test-'));
    write('index.html', '<!doctype html><script type="module" src="/assets/index-A1.js"></script>');
    write('theme-init.js', 'void 0;');
    write('favicon.svg', '<svg/>');
    write('site.webmanifest', '{}');
    write('og-image.png', 'png');
    write('assets/index-A1.js', 'console.log(1)');
    write('assets/index-B2.css', 'body{}');
    write('mediapipe/wasm/vision_wasm_internal.wasm', 'wasm');
    write('models/pose_landmarker_lite.task', 'model');
    write('voice/manifest.json', '{}');
    first = await writeServiceWorker(dir, { entry, root });
    code = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  }, 60_000);

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writes one classic script with the manifest injected', () => {
    expect(first.manifest.precache).toEqual(['/assets/index-A1.js', '/assets/index-B2.css', '/favicon.svg', '/index.html', '/site.webmanifest', '/theme-init.js']);
    expect(first.manifest.shell).toBe('/index.html');
    expect(first.manifest.version).toMatch(/^[0-9a-f]{12}$/);
    expect(first.precacheBytes).toBeGreaterThan(0);
    expect(code).not.toContain(MANIFEST_PLACEHOLDER);
    expect(code).toContain(JSON.stringify(first.manifest));
    // A classic script: vm.Script rejects import and export declarations.
    expect(() => new vm.Script(code)).not.toThrow();
  });

  it('runs as a worker that precaches exactly the manifest', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const stored: string[] = [];
    const cache = { match: async () => undefined, put: async (key: string) => void stored.push(key) };
    const sandbox = {
      URL,
      Response,
      Headers,
      location: { origin: 'https://moveguard-app.vercel.app' },
      registration: { installing: null, waiting: null },
      clients: { matchAll: async () => [], claim: async () => undefined },
      caches: { open: async () => cache, match: async () => undefined, keys: async () => [], delete: async () => true },
      fetch: async () => {
        const response = new Response('x', { status: 200 });
        Object.defineProperty(response, 'type', { value: 'basic' });
        return response;
      },
      skipWaiting: async () => undefined,
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    };
    vm.runInNewContext(code, sandbox);
    expect([...listeners.keys()].sort()).toEqual(['activate', 'fetch', 'install', 'message']);
    const pending: Promise<unknown>[] = [];
    listeners.get('install')!({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
    expect(stored.sort()).toEqual(first.manifest.precache);
  });

  it('gets a new version when a precached file changes, and keeps the files version unless those files change', async () => {
    write('models/pose_landmarker_lite.task', 'another model');
    const sameFiles = await writeServiceWorker(dir, { entry, root });
    expect(sameFiles.manifest).toEqual(first.manifest);

    write('assets/index-B2.css', 'body{color:red}');
    const newCss = await writeServiceWorker(dir, { entry, root });
    expect(newCss.manifest.version).not.toBe(first.manifest.version);
    expect(newCss.manifest.filesVersion).toBe(first.manifest.filesVersion);

    write('voice/manifest.json', '{"cues":[]}');
    const newVoice = await writeServiceWorker(dir, { entry, root });
    expect(newVoice.manifest.filesVersion).not.toBe(first.manifest.filesVersion);
    expect(newVoice.manifest.version).toBe(newCss.manifest.version);
  }, 60_000);

  it('refuses a build without index.html', async () => {
    fs.rmSync(path.join(dir, 'index.html'));
    await expect(writeServiceWorker(dir, { entry, root })).rejects.toThrow(/no index\.html/);
  });
});
