/**
 * Vercel Web Analytics (cookieless page-view statistics, mounted in Root.tsx in Vercel builds). Only the page address without its
 * query string or fragment is sent: campaign parameters (utm_*) are attribution data, which is recorded only with
 * consent (see attribution.ts), so they must not reach the statistics either.
 */
import type { BeforeSendEvent } from '@vercel/analytics/react';

/** The address reduced to origin and path. */
export function analyticsUrl(url: string): string {
  const u = new URL(url);
  return u.origin + u.pathname;
}

export function analyticsBeforeSend(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: analyticsUrl(event.url) };
}
