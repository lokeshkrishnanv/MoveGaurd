import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiTimeZone, deviceTimeZone } from './timeZone';

afterEach(() => vi.restoreAllMocks());

describe('the time zone sent to the API', () => {
  it('passes IANA names and offsets the API accepts', () => {
    for (const zone of ['Europe/London', 'America/Argentina/Buenos_Aires', 'Etc/GMT+5', 'UTC', '+05:30', '-03:00', '+0530']) {
      expect(apiTimeZone(zone)).toBe(zone);
    }
  });

  it('leaves out anything else, so the API counts UTC days instead of refusing the request', () => {
    for (const zone of ['', 'not a zone', '../etc/passwd', 'Europe/London;x', 'x'.repeat(65), '+5:3', undefined, null]) {
      expect(apiTimeZone(zone)).toBeUndefined();
    }
  });

  it('reads the browser zone and survives a browser that cannot say', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Kolkata' } as Intl.ResolvedDateTimeFormatOptions);
    expect(deviceTimeZone()).toBe('Asia/Kolkata');
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => {
      throw new RangeError('no zone');
    });
    expect(deviceTimeZone()).toBeUndefined();
  });
});
