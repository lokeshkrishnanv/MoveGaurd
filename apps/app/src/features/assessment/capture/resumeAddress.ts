/**
 * The capture address names the stored session it records (`/assess/<type>/capture?resume=<clientSessionId>`), so
 * reloading the page during an assessment reopens the interrupted session through CapturePage (camera checks, then
 * the person confirms) instead of a fresh camera setup. The address changes with history.replaceState and the
 * current history.state (the router's entry key and index, and the pain answer), never with a router navigation,
 * which would remount the capture screen. The router is not told: the screen keeps running, and only a reload or a
 * return to this history entry reads the new address.
 */
import type { AssessmentType } from '@moveguard/core';

export const RESUME_PARAM = 'resume';

export type AddressWindow = {
  location: Pick<Location, 'pathname' | 'search' | 'hash'>;
  history: Pick<History, 'replaceState' | 'state'>;
};

function browserWindow(): AddressWindow | undefined {
  return typeof window === 'undefined' ? undefined : window;
}

export function capturePath(type: AssessmentType): string {
  return `/assess/${type}/capture`;
}

function replaceResume(type: AssessmentType, edit: (params: URLSearchParams) => boolean, win: AddressWindow | undefined): boolean {
  if (!win) return false;
  try {
    // A late write after the person left the capture page must not touch another page's address.
    if (win.location.pathname !== capturePath(type)) return false;
    const params = new URLSearchParams(win.location.search);
    if (!edit(params)) return false;
    const search = params.toString();
    win.history.replaceState(win.history.state, '', `${win.location.pathname}${search ? `?${search}` : ''}${win.location.hash}`);
    return true;
  } catch {
    // Some embedded browsers block replaceState: a reload then opens a fresh setup, and Unfinished sessions still
    // offers the stored session.
    return false;
  }
}

/** Point the capture address at this stored session. Returns true when the address changed; never throws. */
export function rememberSessionInAddress(type: AssessmentType, clientSessionId: string, win: AddressWindow | undefined = browserWindow()): boolean {
  return replaceResume(
    type,
    (params) => {
      if (params.get(RESUME_PARAM) === clientSessionId) return false;
      params.set(RESUME_PARAM, clientSessionId);
      return true;
    },
    win,
  );
}

/** Drop this session from the capture address (it was discarded). Returns true when the address changed. */
export function forgetSessionInAddress(type: AssessmentType, clientSessionId: string, win: AddressWindow | undefined = browserWindow()): boolean {
  return replaceResume(
    type,
    (params) => {
      if (params.get(RESUME_PARAM) !== clientSessionId) return false;
      params.delete(RESUME_PARAM);
      return true;
    },
    win,
  );
}
