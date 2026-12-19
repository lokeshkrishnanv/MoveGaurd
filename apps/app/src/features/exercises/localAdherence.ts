/**
 * Routine adherence by the person's own calendar day (Part 9: track adherence). On this device the summary is
 * computed from the routine logs in the device time zone, so an evening session is not credited to the next UTC day
 * and a session just after local midnight counts on the new day. Cloud mode sends the device zone to
 * GET /v1/adherence (`timeZone`, services/data/timeZone.ts), so both modes count the same days.
 */
import { computeAdherence, type AdherenceSummary } from '@moveguard/core';
import type { Repository } from '../../services/data/types';

/** The device's IANA time zone, e.g. "Europe/London" (undefined when the browser does not say). */
export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export async function loadAdherence(
  repo: Pick<Repository, 'mode' | 'listRoutineLogs' | 'getAdherence'>,
  days: number,
  now: Date = new Date(),
  timeZone: string | undefined = deviceTimeZone(),
): Promise<AdherenceSummary> {
  if (repo.mode !== 'local') return repo.getAdherence(days);
  const window = Math.max(1, Math.min(365, Math.floor(days)));
  // One extra day of logs: a local day can begin up to a day before the matching UTC day.
  const logs = await repo.listRoutineLogs({ days: window + 1 });
  return computeAdherence(logs, window, now, timeZone);
}
