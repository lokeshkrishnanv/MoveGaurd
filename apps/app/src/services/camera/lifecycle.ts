/**
 * Browser interruption signals (docs/reference/ai-voice-apis.md §6, §8).
 * `visibilitychange` → hidden may be the last event a mobile page gets, so callers checkpoint immediately.
 * `freeze`/`resume` are Chromium-only; they compile through the string overload of addEventListener.
 */

export interface PageLifecycleHandlers {
  onHidden(): void;
  onVisible(): void;
  onFreeze?(): void;
  onPageHide?(persisted: boolean): void;
  onPageShow?(persisted: boolean): void;
}

export function watchPageLifecycle(h: PageLifecycleHandlers): () => void {
  const onVisibility = (): void => (document.visibilityState === 'hidden' ? h.onHidden() : h.onVisible());
  const onFreeze = (): void => h.onFreeze?.();
  const onPageHide = (e: PageTransitionEvent): void => h.onPageHide?.(e.persisted);
  const onPageShow = (e: PageTransitionEvent): void => h.onPageShow?.(e.persisted);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('freeze', onFreeze);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('freeze', onFreeze);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
  };
}

interface BatteryLike extends EventTarget {
  charging: boolean;
  level: number;
}

/**
 * Low battery (< 15 % and not charging) via the Battery Status API, which only Chromium browsers expose.
 * Low Power Mode cannot be detected by any browser API; the capture screen infers a struggling device only
 * from a sustained low frame rate and says "may be saving power", never that Low Power Mode is on.
 * Resolves to null when the API is unavailable (Safari, Firefox).
 */
export async function watchLowBattery(onChange: (low: boolean, level: number) => void): Promise<(() => void) | null> {
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
  if (typeof nav.getBattery !== 'function') return null;
  let battery: BatteryLike;
  try {
    battery = await nav.getBattery();
  } catch {
    return null;
  }
  const check = (): void => onChange(!battery.charging && battery.level < 0.15, battery.level);
  battery.addEventListener('levelchange', check);
  battery.addEventListener('chargingchange', check);
  check();
  return () => {
    battery.removeEventListener('levelchange', check);
    battery.removeEventListener('chargingchange', check);
  };
}
