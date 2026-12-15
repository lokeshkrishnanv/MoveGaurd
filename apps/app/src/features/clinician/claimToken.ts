/**
 * Shared-passport link handling (`/shared#<token>`). The token is read from the URL fragment, removed from the
 * address bar straight away and kept only in memory. It is never written to storage or logged.
 */
import { ApiError, OfflineError } from '../../services/data/types';

/** Tokens are 32 random bytes in base64url (43 characters); allow some headroom. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

/** Accepts "#<token>" or "#token=<token>"; anything else is not a token. */
export function parseShareToken(hash: string | null | undefined): string | null {
  if (!hash) return null;
  let value = hash.startsWith('#') ? hash.slice(1) : hash;
  if (value.startsWith('token=')) value = value.slice('token='.length);
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  return TOKEN_PATTERN.test(value) ? value : null;
}

type UrlWindow = { location: Pick<Location, 'hash' | 'pathname' | 'search'>; history: Pick<History, 'replaceState' | 'state'> };

/**
 * Reads the token and immediately removes the fragment from the URL (same path and query, same history entry),
 * so it does not stay in the address bar, history or screenshots.
 */
export function takeShareTokenFromUrl(win: UrlWindow = window): string | null {
  const hash = win.location.hash;
  const token = parseShareToken(hash);
  if (hash) {
    try {
      win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}`);
    } catch {
      // Some embedded browsers block replaceState; the token is still only held in memory.
    }
  }
  return token;
}

export type ClaimFailure = 'gone' | 'forbidden' | 'invalid' | 'rate_limited' | 'offline' | 'unknown';

export function classifyClaimError(err: unknown): ClaimFailure {
  if (err instanceof OfflineError) return 'offline';
  if (err instanceof ApiError) {
    if (err.status === 410 || err.code === 'gone') return 'gone';
    if (err.status === 403 || err.code === 'forbidden') return 'forbidden';
    if (err.status === 404 || err.status === 400 || err.status === 422) return 'invalid';
    if (err.status === 429) return 'rate_limited';
  }
  return 'unknown';
}

export const CLAIM_FAILURE_TEXT: Record<ClaimFailure, { title: string; body: string }> = {
  gone: {
    title: 'This link is no longer active',
    body: 'The person who shared it has revoked it, or it has expired. Ask them for a new link if you still need access.',
  },
  forbidden: {
    title: 'Another clinician has already opened this link',
    body: 'A share link can be claimed by one verified clinician only. Ask the person to create a new link for you.',
  },
  invalid: {
    title: 'This link is not valid',
    body: 'The link may be incomplete. Ask the person who shared it to copy the whole link again.',
  },
  rate_limited: {
    title: 'Too many attempts',
    body: 'Please wait a while and open the link again.',
  },
  offline: {
    title: 'You appear to be offline',
    body: 'Connect to the internet and open the link again.',
  },
  unknown: {
    title: 'The link could not be opened',
    body: 'Something went wrong. Please open the link again in a moment.',
  },
};
