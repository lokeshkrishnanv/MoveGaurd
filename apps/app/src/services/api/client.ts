/**
 * Typed fetch wrapper for the MoveGuard API (docs/API.md).
 *
 * - JSON in and out, `Authorization: Bearer <Firebase ID token>`, no cookies.
 * - 20 s timeout per attempt (AbortController), covering the response body.
 * - One retry on 401 `unauthenticated` with a forced token refresh (never for `reauth_required`).
 * - `Retry-After` honoured: short waits on GET are retried once after the delay; otherwise the ApiError carries
 *   `retryAfterSec` so callers can tell the person when to try again.
 * - Error envelopes → ApiError, network failures and timeouts → OfflineError.
 * - Responses can be validated with zod; a mismatch fails closed with a safe `invalid_response` error.
 * Never logs request/response bodies or tokens.
 */
import type { ZodType } from 'zod';
import { ApiError, OfflineError } from '../data/types';
import { SAFE_MESSAGES, isAbortError, isNetworkFailure, parseRetryAfter, toApiError } from './errors';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';
export type QueryValue = string | number | boolean | null | undefined;

export interface ApiClientOptions {
  baseUrl: string;
  /** Current ID token; `forceRefresh` asks the auth layer for a fresh one. Resolves null when signed out. */
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  /** Injected for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Per-attempt timeout (default 20 000 ms). */
  timeoutMs?: number;
  /** Longest Retry-After (seconds) that is waited out automatically for GET requests (default 5). */
  maxAutoRetryAfterSec?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions<T> {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, QueryValue>;
  /** Validates (and types) the JSON response. */
  schema?: ZodType<T>;
  /** Send the ID token (default true). */
  auth?: boolean;
  /** 'json' (default), 'blob' (downloads, audio) or 'none' (ignore the body). */
  responseType?: 'json' | 'blob' | 'none';
  signal?: AbortSignal;
  timeoutMs?: number;
}

type ReadOptions<T> = Omit<RequestOptions<T>, 'method' | 'body'>;

export interface ApiClient {
  readonly baseUrl: string;
  request<T = unknown>(path: string, options?: RequestOptions<T>): Promise<T>;
  get<T = unknown>(path: string, options?: ReadOptions<T>): Promise<T>;
  post<T = unknown>(path: string, body?: unknown, options?: ReadOptions<T>): Promise<T>;
  put<T = unknown>(path: string, body?: unknown, options?: ReadOptions<T>): Promise<T>;
  delete<T = void>(path: string, body?: unknown, options?: ReadOptions<T>): Promise<T>;
}

export const DEFAULT_TIMEOUT_MS = 20_000;

interface RawResponse {
  status: number;
  ok: boolean;
  headers: Headers;
  /** Parsed JSON, a Blob, or null */
  body: unknown;
  /** true when a JSON body could not be parsed */
  unreadable: boolean;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function buildUrl(baseUrl: string, path: string, query?: Record<string, QueryValue>): string {
  if (!path.startsWith('/')) throw new Error('API paths must start with "/"');
  const url = new URL(baseUrl.replace(/\/+$/, '') + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** Encodes one path segment (ids, types) so user data can never change the route. */
export const seg = (value: string): string => encodeURIComponent(value);

export function createApiClient(options: ApiClientOptions): ApiClient {
  const fetchImpl = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const defaultTimeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAutoRetry = options.maxAutoRetryAfterSec ?? 5;
  const sleep = options.sleep ?? defaultSleep;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  async function token(force: boolean): Promise<string> {
    let value: string | null;
    try {
      value = await options.getIdToken(force);
    } catch (err) {
      if (isNetworkFailure(err)) throw new OfflineError();
      throw new ApiError(401, 'unauthenticated', SAFE_MESSAGES.unauthenticated);
    }
    if (!value) throw new ApiError(401, 'unauthenticated', SAFE_MESSAGES.unauthenticated);
    return value;
  }

  async function once(url: string, init: RequestInit, responseType: 'json' | 'blob' | 'none', timeoutMs: number, signal?: AbortSignal): Promise<RawResponse> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      let body: unknown = null;
      let unreadable = false;
      const wantsBlob = res.ok && responseType === 'blob';
      if (wantsBlob) {
        body = await res.blob();
      } else if (res.status !== 204 && !(res.ok && responseType === 'none')) {
        const text = await res.text();
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            unreadable = true;
          }
        }
      }
      return { status: res.status, ok: res.ok, headers: res.headers, body, unreadable };
    } catch (err) {
      if (signal?.aborted && !timedOut) throw err;
      if (timedOut) throw new OfflineError(SAFE_MESSAGES.timeout);
      if (isAbortError(err) || isNetworkFailure(err)) throw new OfflineError();
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async function request<T>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    const url = buildUrl(baseUrl, path, opts.query);
    const useAuth = opts.auth !== false;
    const responseType = opts.responseType ?? 'json';
    const timeoutMs = opts.timeoutMs ?? defaultTimeout;

    const headers: Record<string, string> = { Accept: responseType === 'blob' ? '*/*' : 'application/json' };
    let payload: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(opts.body);
    }
    const send = async (bearer: string | null) => {
      const h = bearer ? { ...headers, Authorization: `Bearer ${bearer}` } : headers;
      return once(url, { method, headers: h, body: payload, credentials: 'omit', cache: 'no-store' }, responseType, timeoutMs, opts.signal);
    };

    let res = await send(useAuth ? await token(false) : null);

    if (res.status === 401 && useAuth && errorCode(res) !== 'reauth_required') {
      res = await send(await token(true));
    }

    if ((res.status === 429 || res.status === 503) && method === 'GET') {
      const wait = parseRetryAfter(res.headers.get('Retry-After'));
      if (wait !== undefined && wait <= maxAutoRetry) {
        await sleep(wait * 1000);
        res = await send(useAuth ? await token(false) : null);
      }
    }

    if (!res.ok) throw toApiError(res.status, res.body, res.headers);
    if (res.unreadable) throw invalidResponse(res.status);
    if (responseType === 'none' || res.status === 204) return undefined as T;
    if (responseType === 'blob') return res.body as T;
    if (opts.schema) {
      const parsed = opts.schema.safeParse(res.body);
      if (!parsed.success) throw invalidResponse(res.status);
      return parsed.data;
    }
    return res.body as T;
  }

  return {
    baseUrl,
    request,
    get: (path, o) => request(path, { ...o, method: 'GET' }),
    post: (path, body, o) => request(path, { ...o, method: 'POST', body }),
    put: (path, body, o) => request(path, { ...o, method: 'PUT', body }),
    delete: (path, body, o) => request(path, { ...o, method: 'DELETE', body }),
  };
}

function errorCode(res: RawResponse): string | undefined {
  const code = (res.body as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === 'string' ? code : undefined;
}

function invalidResponse(status: number): ApiError {
  return new ApiError(status, 'invalid_response', SAFE_MESSAGES.invalid_response);
}
