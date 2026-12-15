/**
 * Mapping of HTTP responses to the app's error types (docs/API.md "Errors").
 * Never includes request or response bodies, tokens or stack traces in messages.
 */
import { ApiError, OfflineError, type ApiErrorDetail } from '../data/types';

/** Plain-language fallback messages per API error code. */
export const SAFE_MESSAGES: Readonly<Record<string, string>> = {
  unauthenticated: 'Your session has ended. Please sign in again.',
  reauth_required: 'For your security, please confirm your password and try again.',
  forbidden: 'You do not have access to this.',
  not_found: 'We could not find what you were looking for.',
  conflict: 'This could not be done in the current state. Refresh the page and try again.',
  gone: 'This link has expired or was revoked.',
  payload_too_large: 'This recording is too large to send.',
  validation_error: 'Some of the information sent was not valid.',
  rate_limited: 'Too many requests in a short time. Please wait a moment and try again.',
  not_configured: 'This feature is not set up on the MoveGuard server yet.',
  service_unavailable: 'The MoveGuard service is temporarily unavailable. Please try again shortly.',
  internal: 'Something went wrong on our side. Please try again.',
  invalid_response: 'The server sent a response we could not read. Please try again later.',
  timeout: 'The connection timed out. Check your connection and try again.',
  http_error: 'The request could not be completed. Please try again.',
};

const CODE_BY_STATUS: Readonly<Record<number, string>> = {
  400: 'validation_error',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  410: 'gone',
  413: 'payload_too_large',
  422: 'validation_error',
  429: 'rate_limited',
  500: 'internal',
  502: 'service_unavailable',
  503: 'service_unavailable',
  504: 'service_unavailable',
};

const MAX_RETRY_AFTER_SEC = 24 * 60 * 60;

/** Parses a Retry-After header (delta seconds or HTTP date) into whole seconds. */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Math.min(Number(trimmed), MAX_RETRY_AFTER_SEC);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, Math.min(MAX_RETRY_AFTER_SEC, Math.ceil((at - now) / 1000)));
}

interface Envelope {
  code?: string;
  message?: string;
  requestId?: string;
  details?: ApiErrorDetail[];
}

const CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** Reads `{"error": {...}}` defensively; anything unexpected is ignored. */
export function parseErrorEnvelope(body: unknown): Envelope | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const e = error as Record<string, unknown>;
  const out: Envelope = {};
  if (typeof e.code === 'string' && CODE_PATTERN.test(e.code)) out.code = e.code;
  if (typeof e.message === 'string') out.message = e.message;
  if (typeof e.requestId === 'string' && e.requestId.length <= 128) out.requestId = e.requestId;
  if (Array.isArray(e.details)) {
    out.details = e.details
      .filter((d): d is { path: unknown; issue: unknown } => !!d && typeof d === 'object')
      .map((d) => ({ path: String(d.path ?? '').slice(0, 200), issue: String(d.issue ?? '').slice(0, 300) }))
      .slice(0, 50);
  }
  return out;
}

/** Server messages are "safe human text" by contract; still, accept only short plain sentences. */
function usableServerMessage(message: string | undefined): string | null {
  if (!message) return null;
  const text = message.trim();
  if (!text || text.length > 300 || /[<>{}]/.test(text) || /traceback|exception|stack/i.test(text)) return null;
  return text;
}

export function codeForStatus(status: number): string {
  return CODE_BY_STATUS[status] ?? (status >= 500 ? 'internal' : 'http_error');
}

/** Builds an ApiError from a non-2xx response. */
export function toApiError(status: number, body: unknown, headers: Pick<Headers, 'get'>): ApiError {
  const envelope = parseErrorEnvelope(body);
  const code = envelope?.code ?? codeForStatus(status);
  const known = code in SAFE_MESSAGES;
  const message = (known && usableServerMessage(envelope?.message)) || SAFE_MESSAGES[code] || SAFE_MESSAGES.http_error;
  const requestId = envelope?.requestId ?? headers.get('X-Request-Id') ?? undefined;
  return new ApiError(status, code, message, requestId, parseRetryAfter(headers.get('Retry-After')), envelope?.details);
}

/** True for errors that mean "no connection" (fetch TypeError, Firebase network failure, OfflineError). */
export function isNetworkFailure(err: unknown): boolean {
  if (err instanceof OfflineError) return true;
  if (err instanceof TypeError) return true;
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'auth/network-request-failed';
}

export function isAbortError(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === 'AbortError';
}
