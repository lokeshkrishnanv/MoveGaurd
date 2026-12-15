/**
 * Model download with real byte progress (ReadableStream + Content-Length) and Cache API reuse for offline use
 * (docs/reference/mediapipe-pose.md §5). Never reports a percentage it cannot measure.
 */

export interface ModelProgress {
  loaded: number;
  /** null when the size is unknown (no Content-Length, or a compressed response whose length does not match) */
  total: number | null;
  fromCache: boolean;
}

export const MODEL_CACHE_NAME = 'mg-pose-models-v1';

/**
 * Byte sizes of the self-hosted model files (docs/reference/mediapipe-pose.md). Used as the progress total only
 * when the server omits Content-Length (chunked or compressed responses); dropped if more bytes arrive.
 */
export const KNOWN_MODEL_BYTES: Readonly<Record<string, number>> = {
  '/models/pose_landmarker_full.task': 9_398_198,
  '/models/pose_landmarker_lite.task': 5_777_746,
};

export class ModelFetchError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly offline: boolean,
  ) {
    super(message);
    this.name = 'ModelFetchError';
  }
}

/** Content-Length header → positive integer bytes, or null. */
export function parseContentLength(header: string | null | undefined): number | null {
  if (header === null || header === undefined) return null;
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** "3.1 of 9.4 MB" (decimal megabytes, one decimal), or "3.1 MB" when the total is unknown. */
export function formatModelProgress(p: Pick<ModelProgress, 'loaded' | 'total'>): string {
  const mb = (b: number): string => (Math.max(0, b) / 1_000_000).toFixed(1);
  return p.total ? `${mb(Math.min(p.loaded, p.total))} of ${mb(p.total)} MB` : `${mb(p.loaded)} MB`;
}

async function openCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(MODEL_CACHE_NAME);
  } catch {
    return null;
  }
}

/** Whether the model is already stored on this device (usable offline). */
export async function isModelCached(url: string): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  try {
    return !!(await cache.match(url));
  } catch {
    return false;
  }
}

/** Read a response body chunk by chunk, reporting progress after each chunk. */
export async function readWithProgress(
  response: Response,
  onProgress: (p: ModelProgress) => void,
  fromCache: boolean,
  expectedBytes: number | null = null,
): Promise<Uint8Array> {
  const encoded = !!response.headers.get('Content-Encoding');
  const total = (encoded ? null : parseContentLength(response.headers.get('Content-Length'))) ?? expectedBytes;
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    onProgress({ loaded: buf.byteLength, total: buf.byteLength, fromCache });
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  onProgress({ loaded: 0, total, fromCache });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    loaded += value.byteLength;
    // A gzip response reports the compressed length: never show more than 100 %.
    onProgress({ loaded, total: total !== null && loaded <= total ? total : null, fromCache });
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function fetchModelWithProgress(
  url: string,
  onProgress: (p: ModelProgress) => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const cache = await openCache();
  let cached: Response | undefined;
  try {
    cached = cache ? await cache.match(url) : undefined;
  } catch {
    cached = undefined;
  }
  let response: Response;
  if (cached) {
    response = cached;
  } else {
    try {
      response = await fetch(url, { signal });
    } catch (err) {
      if (signal?.aborted) throw err;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      // status null = the request itself failed (offline, server unreachable).
      throw new ModelFetchError(err instanceof Error ? err.message : 'Network request failed', null, offline);
    }
    if (!response.ok) throw new ModelFetchError(`Model request failed (HTTP ${response.status})`, response.status, false);
  }
  const bytes = await readWithProgress(response, onProgress, !!cached, KNOWN_MODEL_BYTES[url] ?? null);
  if (bytes.byteLength < 1024) throw new ModelFetchError('The model file is incomplete', null, false);
  if (!cached && cache) {
    const headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.byteLength) };
    await cache.put(url, new Response(bytes.slice(), { headers })).catch(() => undefined);
  }
  return bytes;
}
