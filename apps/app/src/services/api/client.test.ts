import { describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError } from '../data/types';
import { createApiClient } from './client';
import { capabilitiesSchema } from './schemas';

const BASE = 'https://api.example.test';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

const envelope = (code: string, message = 'Server message.') => ({ error: { code, message, requestId: 'req-1' } });

function authHeader(call: unknown[]): string | undefined {
  const init = call[1] as RequestInit;
  return (init.headers as Record<string, string>).Authorization;
}

describe('API client', () => {
  it('retries once on 401 with a forced token refresh', async () => {
    const getIdToken = vi.fn(async (force?: boolean) => (force ? 'fresh-token' : 'stale-token'));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(401, envelope('unauthenticated')))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const client = createApiClient({ baseUrl: BASE, getIdToken, fetch });

    await expect(client.get('/v1/me')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(authHeader(fetch.mock.calls[0])).toBe('Bearer stale-token');
    expect(authHeader(fetch.mock.calls[1])).toBe('Bearer fresh-token');
    expect(getIdToken).toHaveBeenLastCalledWith(true);
  });

  it('does not retry when the server asks for re-authentication', async () => {
    const fetch = vi.fn().mockResolvedValue(json(401, envelope('reauth_required')));
    const client = createApiClient({ baseUrl: BASE, getIdToken: async () => 'token', fetch });
    await expect(client.delete('/v1/me', { confirm: 'DELETE' })).rejects.toMatchObject({ status: 401, code: 'reauth_required' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports Retry-After on 429 without retrying writes', async () => {
    const fetch = vi.fn().mockResolvedValue(json(429, envelope('rate_limited'), { 'Retry-After': '30' }));
    const client = createApiClient({ baseUrl: BASE, getIdToken: async () => 'token', fetch });
    const err = await client.post('/v1/assessments', { a: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 429, code: 'rate_limited', retryAfterSec: 30, requestId: 'req-1' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('waits out a short Retry-After once for reads', async () => {
    const sleep = vi.fn(async () => undefined);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(429, envelope('rate_limited'), { 'Retry-After': '2' }))
      .mockResolvedValueOnce(json(200, { items: [] }));
    const client = createApiClient({ baseUrl: BASE, getIdToken: async () => 'token', fetch, sleep });
    await expect(client.get('/v1/assessments')).resolves.toEqual({ items: [] });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('maps network failures and timeouts to OfflineError', async () => {
    const offline = createApiClient({
      baseUrl: BASE,
      getIdToken: async () => 'token',
      fetch: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    });
    await expect(offline.get('/v1/me')).rejects.toBeInstanceOf(OfflineError);

    const hanging = createApiClient({
      baseUrl: BASE,
      getIdToken: async () => 'token',
      timeoutMs: 20,
      fetch: (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    await expect(hanging.get('/v1/me')).rejects.toBeInstanceOf(OfflineError);
  });

  it('fails closed when a validated response has the wrong shape', async () => {
    const fetch = vi.fn().mockResolvedValue(json(200, { auth: 'yes' }));
    const client = createApiClient({ baseUrl: BASE, getIdToken: async () => 'token', fetch });
    await expect(client.get('/v1/capabilities', { schema: capabilitiesSchema })).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('never shows raw server internals in error messages', async () => {
    const fetch = vi.fn().mockResolvedValue(json(500, { error: { code: 'internal', message: 'Traceback (most recent call last): ...' } }));
    const client = createApiClient({ baseUrl: BASE, getIdToken: async () => 'token', fetch });
    const err = (await client.get('/v1/me').catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(500);
    expect(err.message).not.toMatch(/traceback/i);
  });
});
