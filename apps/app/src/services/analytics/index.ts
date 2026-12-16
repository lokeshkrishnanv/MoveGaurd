/**
 * Vercel Web Analytics (cookieless page-view statistics, mounted in main.tsx). Before an event is sent, the address
 * is reduced to origin and path, and path segments that identify a person's data are replaced with "[id]". The query
 * string (campaign parameters) and the fragment (clinician share tokens, see features/clinician/claimToken.ts) are
 * never sent.
 */
import type { BeforeSendEvent } from '@vercel/analytics/react';

/** Routes whose dynamic segment identifies an assessment, a session or a data-sharing grant (see App.tsx). */
const PRIVATE_SEGMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/results\/[^/]+/, '/results/[id]'],
  [/^\/assess\/session\/[^/]+/, '/assess/session/[id]'],
  [/^\/clinician\/athletes\/[^/]+/, '/clinician/athletes/[id]'],
];

export function analyticsUrl(url: string): string {
  const u = new URL(url);
  let path = u.pathname;
  for (const [pattern, replacement] of PRIVATE_SEGMENTS) path = path.replace(pattern, replacement);
  return u.origin + path;
}

export function analyticsBeforeSend(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: analyticsUrl(event.url) };
}
