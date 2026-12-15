/** Small web-standard Request/Response helpers shared by the AI functions. Never echo request content in errors. */

export type ApiErrorCode =
  | 'bad_request'
  | 'too_large'
  | 'unsupported_media_type'
  | 'method_not_allowed'
  | 'forbidden'
  | 'invalid_signature'
  | 'rate_limited'
  | 'not_configured'
  | 'upstream_unavailable'
  | 'invalid_output'
  | 'timeout'
  | 'internal';

const BASE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export function errorResponse(status: number, code: ApiErrorCode, message: string, headers: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, headers);
}

export function binary(bytes: Uint8Array<ArrayBuffer>, contentType: string, headers: Record<string, string> = {}): Response {
  return new Response(bytes, {
    status: 200,
    headers: { ...BASE_HEADERS, 'Content-Type': contentType, 'Content-Length': String(bytes.byteLength), ...headers },
  });
}

export function methodNotAllowed(allowed: string[]): Response {
  return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { Allow: allowed.join(', ') });
}

export function rateLimited(retryAfterSec: number): Response {
  return errorResponse(429, 'rate_limited', 'Too many requests. Please wait a moment and try again.', {
    'Retry-After': String(Math.max(1, Math.ceil(retryAfterSec))),
  });
}

/**
 * Browsers mark cross-site fetches with Sec-Fetch-Site; refusing them stops other websites from using these
 * endpoints through visitors' browsers. Non-browser clients are bounded by the rate limits instead.
 */
export function isCrossSiteBrowserRequest(request: Request): boolean {
  return request.headers.get('sec-fetch-site') === 'cross-site';
}

/** Client IP for rate limiting (Vercel sets x-real-ip / x-forwarded-for). Not logged. */
export function clientIp(request: Request): string {
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real.slice(0, 64);
  const fwd = request.headers.get('x-forwarded-for');
  const first = fwd?.split(',')[0]?.trim();
  return first ? first.slice(0, 64) : 'unknown';
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; response: Response };

/** Reads a JSON body with a hard byte cap (checked on Content-Length and while streaming). */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!type.startsWith('application/json')) {
    return { ok: false, response: errorResponse(415, 'unsupported_media_type', 'Send JSON (Content-Type: application/json).') };
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: errorResponse(413, 'too_large', 'Request body is too large.') };
  }
  if (!request.body) return { ok: false, response: errorResponse(400, 'bad_request', 'Request body is required.') };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, response: errorResponse(413, 'too_large', 'Request body is too large.') };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, response: errorResponse(400, 'bad_request', 'Could not read the request body.') };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: errorResponse(400, 'bad_request', 'Request body must be valid JSON.') };
  }
}

/** Log only coarse, non-sensitive facts (event, status, code). Never bodies, prompts, outputs or keys. */
export function logEvent(fn: string, event: string, detail: Record<string, string | number | boolean> = {}): void {
  console.warn(`[${fn}] ${event}`, JSON.stringify(detail));
}
