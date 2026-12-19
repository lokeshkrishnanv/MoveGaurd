/**
 * The build manifest injected into /sw.js (the "inject manifest" pattern): which files the worker precaches and the
 * versions that name its caches. vitePlugin.ts builds it from the build output; worker.ts reads it. No Node, DOM or
 * worker APIs here.
 */
import { CACHE_PREFIX } from './protocol';

export interface ServiceWorkerManifest {
  /** Hash of this sw.js and every precached file. Names the shell cache, so every build gets a cache of its own. */
  version: string;
  /**
   * Hash of the files kept on first use (/mediapipe/, /voice/). Names their cache, so a build that leaves them
   * unchanged keeps what earlier builds stored, and a build that changes them starts afresh.
   */
  filesVersion: string;
  /** The app shell, served for page loads while offline. */
  shell: string;
  /** Site paths precached when the worker installs. */
  precache: string[];
}

/** Identifier in the bundled worker that the build replaces with the manifest. It must occur exactly once. */
export const MANIFEST_PLACEHOLDER = '__MG_SW_MANIFEST__';

export const SHELL_PATH = '/index.html';

/** Root files that are never precached: the worker itself, and the link-preview image only crawlers fetch. */
const NOT_PRECACHED = new Set(['sw.js', 'og-image.png']);

export function shellCacheName(manifest: Pick<ServiceWorkerManifest, 'version'>): string {
  return `${CACHE_PREFIX}shell-${manifest.version}`;
}

export function filesCacheName(manifest: Pick<ServiceWorkerManifest, 'filesVersion'>): string {
  return `${CACHE_PREFIX}files-${manifest.filesVersion}`;
}

/**
 * The files of a build that are precached, from their paths relative to the output folder: the shell (index.html,
 * and 404.html when the build has one), everything under assets/ (every hashed JS and CSS chunk, so every lazy route
 * opens offline, and the fonts) and the other files at the root (theme-init.js, the icons, the web manifest).
 * Never the folders kept on first use or by the pose model loader (mediapipe/, voice/, models/), sw.js itself,
 * source maps, hidden files or the link-preview image. Returns sorted site paths ("/assets/...").
 */
export function selectPrecache(files: readonly string[]): string[] {
  const selected = new Set<string>();
  for (const file of files) {
    const relative = file.replace(/\\/g, '/').replace(/^\.?\/+/, '');
    const segments = relative.split('/');
    if (relative === '' || segments.some((segment) => segment === '' || segment.startsWith('.'))) continue;
    if (relative.endsWith('.map')) continue;
    const inAssets = segments.length > 1 && segments[0] === 'assets';
    const atRoot = segments.length === 1 && !NOT_PRECACHED.has(relative);
    if (inAssets || atRoot) selected.add(`/${relative}`);
  }
  return [...selected].sort();
}

/** Replaces the placeholder in the bundled worker with the manifest. Throws unless it occurs exactly once. */
export function injectManifest(code: string, manifest: ServiceWorkerManifest): string {
  const parts = code.split(MANIFEST_PLACEHOLDER);
  if (parts.length !== 2) {
    throw new Error(`The bundled service worker must reference ${MANIFEST_PLACEHOLDER} exactly once (found ${parts.length - 1}).`);
  }
  return parts.join(JSON.stringify(manifest));
}
