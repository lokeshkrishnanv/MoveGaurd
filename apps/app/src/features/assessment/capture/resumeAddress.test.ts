import { describe, expect, it, vi } from 'vitest';
import { forgetSessionInAddress, rememberSessionInAddress, type AddressWindow } from './resumeAddress';

function fakeWindow(path: string, state: unknown = { usr: { painReported: true }, key: 'k1', idx: 3 }) {
  const url = new URL(path, 'https://app.test');
  const location = { pathname: url.pathname, search: url.search, hash: url.hash };
  const replaceState = vi.fn((_state: unknown, _title: string, next: string) => {
    const u = new URL(next, 'https://app.test');
    Object.assign(location, { pathname: u.pathname, search: u.search, hash: u.hash });
  });
  const win: AddressWindow = { location, history: { state, replaceState } };
  return { win, replaceState, location };
}

describe('rememberSessionInAddress', () => {
  it('adds ?resume=<id> to the capture address and keeps history.state, other parameters and the fragment', () => {
    const state = { usr: { painReported: true }, key: 'k1', idx: 3 };
    const { win, replaceState, location } = fakeWindow('/assess/squat/capture?x=1#top', state);
    expect(rememberSessionInAddress('squat', 'abc 1', win)).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState.mock.calls[0]![0]).toBe(state);
    expect(replaceState.mock.calls[0]![2]).toBe('/assess/squat/capture?x=1&resume=abc+1#top');
    expect(new URLSearchParams(location.search).get('resume')).toBe('abc 1');
  });

  it('does nothing when the address already names the session', () => {
    const { win, replaceState } = fakeWindow('/assess/squat/capture?resume=s1');
    expect(rememberSessionInAddress('squat', 's1', win)).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('never touches another page (a late write after leaving the capture page)', () => {
    for (const path of ['/assess/recover', '/assess/squat', '/assess/running/capture', '/dashboard']) {
      const { win, replaceState } = fakeWindow(path);
      expect(rememberSessionInAddress('squat', 's1', win)).toBe(false);
      expect(replaceState).not.toHaveBeenCalled();
    }
  });

  it('never throws when the browser blocks replaceState or there is no window', () => {
    const { win } = fakeWindow('/assess/squat/capture');
    win.history.replaceState = () => {
      throw new Error('SecurityError');
    };
    expect(rememberSessionInAddress('squat', 's1', win)).toBe(false);
    expect(rememberSessionInAddress('squat', 's1', undefined)).toBe(false);
  });
});

describe('forgetSessionInAddress', () => {
  it('removes only this session from the address', () => {
    const { win, replaceState, location } = fakeWindow('/assess/squat/capture?resume=s1');
    expect(forgetSessionInAddress('squat', 'other', win)).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
    expect(forgetSessionInAddress('squat', 's1', win)).toBe(true);
    expect(location.search).toBe('');
    expect(replaceState.mock.calls[0]![2]).toBe('/assess/squat/capture');
  });
});
