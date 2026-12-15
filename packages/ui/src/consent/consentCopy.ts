/** Consent wording shared by the banner and the dialog (plain, honest, no em dashes). */
export const CONSENT_COPY = {
  bannerTitle: 'Privacy choices',
  bannerBody:
    'MoveGuard uses no advertising or analytics cookies. Your theme and this choice are stored on this device. If you allow attribution, we record campaign details such as utm_source for this visit only, to understand how people find MoveGuard.',
  /** Shorter wording for the compact bar on narrow screens (same meaning). */
  bannerBodyShort: 'No advertising or analytics cookies. Attribution, if you allow it, records campaign details for this visit only.',
  dialogTitle: 'Cookie preferences',
  dialogDescription:
    'MoveGuard uses no advertising or analytics cookies and no third-party trackers. Choose what this device may remember.',
  essential:
    'Always on. Remembers your theme and this privacy choice on this device, so MoveGuard keeps the settings you chose.',
  attribution:
    'Records campaign parameters such as utm_source for this visit only, to understand how people find MoveGuard. No third-party trackers.',
} as const;
