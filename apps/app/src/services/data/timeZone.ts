/**
 * The device's time zone for requests that count calendar days (GET /v1/adherence `timeZone`), so a late-evening or
 * just-after-midnight session counts on the day the person did it. Only a value the API accepts is ever sent: an IANA
 * zone name or a ±HH:MM offset of at most 64 characters (services/api/app/services/routines.py TIME_ZONE_PATTERN).
 */
const TIME_ZONE_PATTERN = /^(?:[A-Za-z][A-Za-z0-9_+/-]{0,63}|[+-][0-9]{2}(?::?[0-9]{2})?)$/;

/** A zone the API accepts, or undefined (the API then counts UTC days). */
export function apiTimeZone(zone: string | undefined | null): string | undefined {
  return typeof zone === 'string' && zone.length <= 64 && TIME_ZONE_PATTERN.test(zone) ? zone : undefined;
}

/** The browser's IANA time zone, e.g. "Europe/London" (undefined when the browser does not say). */
export function deviceTimeZone(): string | undefined {
  try {
    return apiTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return undefined;
  }
}
