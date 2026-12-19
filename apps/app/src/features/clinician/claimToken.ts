/**
 * Shared-passport link handling (`/shared#<token>`). At start-up, before the router or any route guard reads the URL,
 * main.tsx moves the token from the fragment into memory (captureShareLink) and removes it from the address bar, so a
 * redirect to sign-in or onboarding never copies it into history.state or back into the URL. The claim page takes it
 * from memory once. It is never written to storage or logged, and an unused token is forgotten after 30 minutes.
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

/** How long a token captured at start-up waits in memory for the claim page (sign-in, onboarding). */
export const PENDING_TOKEN_TTL_MS = 30 * 60_000;

let pending: { token: string; at: number } | null = null;

const isSharedPath = (pathname: string): boolean => /^\/shared\/?$/.test(pathname);

/**
 * Start-up (main.tsx), before the router reads the URL: on /shared, moves a share token from the fragment into memory
 * and clears the fragment. Returns true when a token was captured.
 */
export function captureShareLink(win: UrlWindow = window, now: number = Date.now()): boolean {
  if (!isSharedPath(win.location.pathname) || !win.location.hash) return false;
  const token = takeShareTokenFromUrl(win);
  if (token) pending = { token, at: now };
  return token !== null;
}

/**
 * The share token for the claim page, once: from the address bar when /shared#<token> was opened inside the app,
 * otherwise the one captured at start-up (if it is not too old). Either way it is then only held by the caller.
 */
export function takeShareToken(win: UrlWindow = window, now: number = Date.now()): string | null {
  const fromUrl = takeShareTokenFromUrl(win);
  const held = pending;
  pending = null;
  if (fromUrl) return fromUrl;
  return held && now - held.at <= PENDING_TOKEN_TTL_MS ? held.token : null;
}

/** Last characters of a link's token, shown before claiming so the clinician can compare it with the link they got. */
export function linkCodeEnding(token: string): string {
  return token.slice(-6);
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
