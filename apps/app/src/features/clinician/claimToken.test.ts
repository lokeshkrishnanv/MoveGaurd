import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError } from '../../services/data/types';
import { PENDING_TOKEN_TTL_MS, captureShareLink, classifyClaimError, linkCodeEnding, parseShareToken, takeShareToken, takeShareTokenFromUrl } from './claimToken';

const TOKEN = 'q3J8xZ_k-2mW9vB4nR7tY1uP6sD0fG5hL8cX3aE2iO4';

function fakeWindow(hash: string, pathname = '/shared') {
  const location = { hash, pathname, search: '?ref=mail' };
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

  it('moves the token into memory at start-up and hands it to the claim page once', () => {
    const win = fakeWindow(`#${TOKEN}`);
    expect(captureShareLink(win, 1_000)).toBe(true);
    expect(win.location.hash).toBe('');
    const later = fakeWindow(''); // the claim page, after sign-in: the address bar has no fragment any more
    expect(takeShareToken(later, 2_000)).toBe(TOKEN);
    expect(takeShareToken(later, 2_001)).toBeNull();
  });

  it('forgets a captured token that was not used within 30 minutes', () => {
    captureShareLink(fakeWindow(`#${TOKEN}`), 0);
    expect(takeShareToken(fakeWindow(''), PENDING_TOKEN_TTL_MS + 1)).toBeNull();
  });

  it('captures only on /shared, and prefers a token in the address bar', () => {
    const elsewhere = fakeWindow(`#${TOKEN}`, '/dashboard');
    expect(captureShareLink(elsewhere)).toBe(false);
    expect(elsewhere.history.replaceState).not.toHaveBeenCalled();
    expect(takeShareToken(fakeWindow(''))).toBeNull();

    const other = 'Zp0Q4n1mXc7yT2bV9kLw3sR8eJ5uH6gA0dF1iK4oP7a';
    captureShareLink(fakeWindow(`#${TOKEN}`), 0);
    expect(takeShareToken(fakeWindow(`#${other}`), 1)).toBe(other);
    expect(takeShareToken(fakeWindow(''), 2)).toBeNull(); // the captured one was dropped too
  });

  it('shows only the last characters of a link for comparison', () => {
    expect(linkCodeEnding(TOKEN)).toBe('3aE2iO4'.slice(-6));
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
