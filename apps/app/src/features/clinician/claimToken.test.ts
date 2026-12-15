import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError } from '../../services/data/types';
import { classifyClaimError, parseShareToken, takeShareTokenFromUrl } from './claimToken';

const TOKEN = 'q3J8xZ_k-2mW9vB4nR7tY1uP6sD0fG5hL8cX3aE2iO4';

function fakeWindow(hash: string) {
  const location = { hash, pathname: '/shared', search: '?ref=mail' };
  const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
    location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
  });
  return { location, history: { state: { key: 'k1' }, replaceState } };
}

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('share token handling', () => {
  it('parses the fragment forms it supports and rejects anything else', () => {
    expect(parseShareToken(`#${TOKEN}`)).toBe(TOKEN);
    expect(parseShareToken(`#token=${TOKEN}`)).toBe(TOKEN);
    expect(parseShareToken('#short')).toBeNull();
    expect(parseShareToken('#<script>alert(1)</script>xxxxxxxxxxxxxxxxxxxxxxxxxx')).toBeNull();
    expect(parseShareToken('')).toBeNull();
    expect(parseShareToken('#%E0%A4%A')).toBeNull();
  });

  it('clears the fragment from the URL immediately, keeping the path, query and history state', () => {
    const win = fakeWindow(`#${TOKEN}`);
    expect(takeShareTokenFromUrl(win)).toBe(TOKEN);
    expect(win.history.replaceState).toHaveBeenCalledTimes(1);
    expect(win.history.replaceState).toHaveBeenCalledWith({ key: 'k1' }, '', '/shared?ref=mail');
    expect(win.location.hash).toBe('');
  });

  it('never persists the token', () => {
    const setSession = vi.spyOn(Storage.prototype, 'setItem');
    const win = fakeWindow(`#${TOKEN}`);
    takeShareTokenFromUrl(win);
    expect(setSession).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(TOKEN);
    setSession.mockRestore();
  });

  it('still clears an invalid fragment and returns no token', () => {
    const win = fakeWindow('#nonsense');
    expect(takeShareTokenFromUrl(win)).toBeNull();
    expect(win.history.replaceState).toHaveBeenCalledWith({ key: 'k1' }, '', '/shared?ref=mail');
  });

  it('does nothing without a fragment', () => {
    const win = fakeWindow('');
    expect(takeShareTokenFromUrl(win)).toBeNull();
    expect(win.history.replaceState).not.toHaveBeenCalled();
  });

  it('maps claim errors to the documented outcomes', () => {
    expect(classifyClaimError(new ApiError(410, 'gone', 'Gone'))).toBe('gone');
    expect(classifyClaimError(new ApiError(403, 'forbidden', 'Forbidden'))).toBe('forbidden');
    expect(classifyClaimError(new ApiError(429, 'rate_limited', 'Slow down'))).toBe('rate_limited');
    expect(classifyClaimError(new ApiError(404, 'not_found', 'Missing'))).toBe('invalid');
    expect(classifyClaimError(new OfflineError())).toBe('offline');
    expect(classifyClaimError(new Error('boom'))).toBe('unknown');
  });
});
