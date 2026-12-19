/**
 * Module-level cache of SDF meshes as three BufferGeometry, generated in a small Web Worker pool with
 * a synchronous main-thread fallback (no Worker, worker load failure, or tests). Geometry is shared by
 * every model instance (the hero renders each model twice) and never disposed.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import type { ModelQuality } from '../types';
import { meshJobKey, runMeshJob, type MeshJobResult } from './jobs';

export interface MeshJobStats {
  id: string;
  quality: ModelQuality;
  /** Generation time in milliseconds (inside the worker or on the main thread). */
  ms: number;
  triangles: number;
  vertices: number;
  /** Grid nodes and exact SDF evaluations (narrow band). */
  nodes: number;
  evaluated: number;
  /** True when generated in a worker. */
  worker: boolean;
}

const geometries = new Map<string, THREE.BufferGeometry>();
const pending = new Map<string, Promise<THREE.BufferGeometry>>();
const stats = new Map<string, MeshJobStats>();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version++;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getVersion = (): number => version;

// ---- Worker pool --------------------------------------------------------------------------------

interface Inflight {
  id: string;
  quality: ModelQuality;
  resolve: (r: MeshJobResult) => void;
  reject: (e: Error) => void;
}

let pool: Worker[] | false | null = null;
let rr = 0;
let reqSeq = 0;
const inflight = new Map<number, Inflight>();

function failPool(): void {
  if (pool) for (const w of pool) w.terminate();
  pool = false;
  // Re-run whatever was in flight on the main thread.
  const lost = [...inflight.values()];
  inflight.clear();
  for (const job of lost) runSync(job.id, job.quality).then(job.resolve, job.reject);
}

function getPool(): Worker[] | false {
  if (pool !== null) return pool;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return (pool = false);
  try {
    const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
    const n = Math.max(1, Math.min(3, cores - 1));
    const workers: Worker[] = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./mesher.worker.ts', import.meta.url), { type: 'module', name: 'mg-mesher' });
      w.onmessage = (event: MessageEvent<{ reqId: number; result?: MeshJobResult; error?: string }>) => {
        const { reqId, result, error } = event.data;
        const job = inflight.get(reqId);
        if (!job) return;
        inflight.delete(reqId);
        if (result) job.resolve(result);
        else runSync(job.id, job.quality).then(job.resolve, job.reject); // worker-side failure: retry locally
        if (error && import.meta.env.DEV) console.warn(`[models] mesher worker error for ${job.id}: ${error}`);
      };
      w.onerror = (event) => {
        event.preventDefault();
        failPool();
      };
      workers.push(w);
    }
    pool = workers;
  } catch {
    pool = false;
  }
  return pool;
}

/** Main-thread generation, deferred to a macrotask so a batch of jobs never blocks one frame. */
function runSync(id: string, quality: ModelQuality): Promise<MeshJobResult> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(runMeshJob(id, quality));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }, 0);
  });
}

function runJob(id: string, quality: ModelQuality): Promise<{ result: MeshJobResult; worker: boolean }> {
  const workers = getPool();
  if (!workers) return runSync(id, quality).then((result) => ({ result, worker: false }));
  return new Promise((resolve, reject) => {
    const reqId = ++reqSeq;
    inflight.set(reqId, {
      id,
      quality,
      resolve: (result) => resolve({ result, worker: pool !== false }),
      reject,
    });
    workers[rr++ % workers.length].postMessage({ reqId, id, quality });
  });
}

// ---- Geometry -----------------------------------------------------------------------------------

/** BufferGeometry with position/normal/index, `aSection`/`aOcclusion` attributes and material groups. */
export function toGeometry(r: MeshJobResult): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
  g.setAttribute('aSection', new THREE.BufferAttribute(r.section, 1));
  g.setAttribute('aOcclusion', new THREE.BufferAttribute(r.occlusion, 1));
  g.setIndex(new THREE.BufferAttribute(r.indices, 1));
  for (const grp of r.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = `mg:${r.id}@${r.quality}`;
  return g;
}

/** Load (or return the cached) geometry of a registered mesh job. */
export function loadMeshGeometry(id: string, quality: ModelQuality): Promise<THREE.BufferGeometry> {
  const key = meshJobKey(id, quality);
  const done = geometries.get(key);
  if (done) return Promise.resolve(done);
  const busy = pending.get(key);
  if (busy) return busy;
  const p = runJob(id, quality).then(({ result, worker }) => {
    const g = toGeometry(result);
    geometries.set(key, g);
    pending.delete(key);
    stats.set(key, {
      id,
      quality,
      ms: result.ms,
      triangles: result.triangles,
      vertices: result.positions.length / 3,
      nodes: result.nodes,
      evaluated: result.evaluated,
      worker,
    });
    emit();
    return g;
  });
  p.catch(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

export function getCachedGeometry(id: string, quality: ModelQuality): THREE.BufferGeometry | undefined {
  return geometries.get(meshJobKey(id, quality));
}

/** Warm the cache (e.g. the hero preloading the next variation). Resolves when every mesh is ready. */
export function preloadMeshes(ids: readonly string[], quality: ModelQuality): Promise<void> {
  return Promise.all(ids.map((id) => loadMeshGeometry(id, quality))).then(() => undefined);
}

/** Generation stats of every mesh generated so far (the model lab shows them). */
export function getMeshStats(): MeshJobStats[] {
  return [...stats.values()];
}

/** Re-renders when any mesh finishes (for the lab's stats readout). */
export function useMeshCacheVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

/** Calls `listener` whenever a mesh finishes; returns the unsubscribe function. */
export function subscribeMeshCache(listener: () => void): () => void {
  return subscribe(listener);
}

export interface MeshRequest {
  id: string;
  quality: ModelQuality;
}

let reported = false;

/**
 * Geometries for a set of mesh jobs, keyed by `meshJobKey(id, quality)`; null until all are ready
 * (parts never pop in one by one). Starts generation on mount.
 */
export function useMeshGeometries(requests: readonly MeshRequest[]): Map<string, THREE.BufferGeometry> | null {
  const key = requests.map((r) => meshJobKey(r.id, r.quality)).join('|');
  const v = useSyncExternalStore(subscribe, getVersion, getVersion);
  useEffect(() => {
    for (const r of requests) {
      loadMeshGeometry(r.id, r.quality).catch((err: unknown) => {
        if (!reported) {
          reported = true;
          console.error('[models] mesh generation failed', err);
        }
      });
    }
    // `key` captures the request list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const r of requests) {
      const k = meshJobKey(r.id, r.quality);
      const g = geometries.get(k);
      if (!g) return null;
      out.set(k, g);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
}
