/**
 * Vite plugin (build only, never on the dev server) that builds the service worker after the app: src/sw/sw.ts is
 * bundled into one classic script without imports and written unhashed to <outDir>/sw.js, with this build's manifest
 * injected in place of __MG_SW_MANIFEST__ (see manifest.ts). Runs in Node from vite.config.ts; the app never imports
 * it. Hosts serve /sw.js with Cache-Control: no-cache like every unhashed file (infra/headers.mjs and the generated
 * apps/app/vercel.json), so browsers find a new build on the next page load.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build, type Plugin, type ResolvedConfig } from 'vite';
import { injectManifest, selectPrecache, SHELL_PATH, type ServiceWorkerManifest } from './manifest';
import { SERVICE_WORKER_URL } from './protocol';
import { RUNTIME_PREFIXES } from './routing';

/** 'sw.js', at the root of the output folder. */
const OUTPUT_NAME = SERVICE_WORKER_URL.slice(1);

/** Paths of every file under dir, relative to it, with forward slashes, sorted. */
export function listFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (current: string, prefix: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(current, entry.name), relative);
      else if (entry.isFile()) files.push(relative);
    }
  };
  walk(dir, '');
  return files.sort();
}

/** 12 hex characters of SHA-256 over the seed and the names and contents of the files (paths relative to dir). */
export function hashFiles(dir: string, files: readonly string[], seed = ''): string {
  const hash = createHash('sha256').update(seed);
  for (const file of files) {
    hash.update(`\0${file}\0`);
    hash.update(fs.readFileSync(path.join(dir, file)));
  }
  return hash.digest('hex').slice(0, 12);
}

/** Bundles the worker entry into one classic script (IIFE). The code still contains the manifest placeholder. */
export async function bundleServiceWorker(entry: string, root: string): Promise<string> {
  const result = await build({
    configFile: false,
    envDir: false,
    root,
    publicDir: false,
    logLevel: 'warn',
    mode: 'production',
    build: {
      write: false,
      copyPublicDir: false,
      emptyOutDir: false,
      target: 'es2022',
      minify: true,
      sourcemap: false,
      reportCompressedSize: false,
      lib: { entry, formats: ['iife'], name: 'MoveGuardServiceWorker', fileName: () => OUTPUT_NAME },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((output) => ('output' in output ? output.output : []));
  const [chunk] = outputs;
  if (outputs.length !== 1 || chunk.type !== 'chunk') {
    throw new Error(`The service worker must bundle into one script (got ${outputs.map((output) => output.fileName).join(', ') || 'nothing'}).`);
  }
  return chunk.code;
}

export interface ServiceWorkerOutput {
  manifest: ServiceWorkerManifest;
  /** Total size of the precached files, in bytes. */
  precacheBytes: number;
}

/** Writes <outDir>/sw.js for the build in outDir. */
export async function writeServiceWorker(outDir: string, options: { entry: string; root: string }): Promise<ServiceWorkerOutput> {
  const files = listFiles(outDir).filter((file) => file !== OUTPUT_NAME);
  const precache = selectPrecache(files);
  if (!precache.includes(SHELL_PATH)) throw new Error(`${outDir} has no index.html, so there is no app shell to precache.`);
  const precacheFiles = precache.map((sitePath) => sitePath.slice(1));
  const runtimeFiles = files.filter((file) => RUNTIME_PREFIXES.some((prefix) => `/${file}`.startsWith(prefix)));
  const code = await bundleServiceWorker(options.entry, options.root);
  const manifest: ServiceWorkerManifest = {
    // The worker's own code counts too: a changed worker with the same files still gets caches of its own.
    version: hashFiles(outDir, precacheFiles, code),
    filesVersion: hashFiles(outDir, runtimeFiles),
    shell: SHELL_PATH,
    precache,
  };
  fs.writeFileSync(path.join(outDir, OUTPUT_NAME), injectManifest(code, manifest));
  const precacheBytes = precacheFiles.reduce((sum, file) => sum + fs.statSync(path.join(outDir, file)).size, 0);
  return { manifest, precacheBytes };
}

export function serviceWorkerPlugin(options: { entry?: string } = {}): Plugin {
  let config: ResolvedConfig | undefined;
  return {
    name: 'moveguard-service-worker',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    writeBundle: {
      // After the bundle is written; the public folder was copied before it (Vite does that at renderStart).
      order: 'post',
      async handler() {
        if (!config || config.build.ssr) return;
        const outDir = path.resolve(config.root, config.build.outDir);
        const entry = options.entry ?? path.resolve(config.root, 'src/sw/sw.ts');
        const { manifest, precacheBytes } = await writeServiceWorker(outDir, { entry, root: config.root });
        config.logger.info(
          `${OUTPUT_NAME}: ${manifest.precache.length} files precached (${Math.round(precacheBytes / 1024)} kB), version ${manifest.version}`,
        );
      },
    },
  };
}
