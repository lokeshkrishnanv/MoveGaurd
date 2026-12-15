import { useCallback, useSyncExternalStore } from 'react';
import {
  getConsent,
  openConsentPreferences,
  setConsent as saveConsent,
  subscribeConsent,
  type ConsentChoice,
  type ConsentRecord,
} from './consentStore';

export interface UseConsentResult {
  /** True once the visitor has chosen (either option). */
  decided: boolean;
  /** True only when the visitor allowed attribution. */
  attribution: boolean;
  /** When the choice was made (ISO 8601), or null. */
  decidedAt: string | null;
  /** Saves a choice, persists it and fires `consentchange`. */
  setConsent: (choice: ConsentChoice) => void;
  /** Opens the preferences dialog of the mounted <CookieConsent>. */
  openPreferences: () => void;
}

const serverSnapshot = (): ConsentRecord | null => null;

/** The visitor's consent choice, kept in sync across components and tabs. */
export function useConsent(): UseConsentResult {
  const record = useSyncExternalStore(subscribeConsent, getConsent, serverSnapshot);
  const setConsent = useCallback((choice: ConsentChoice) => {
    saveConsent(choice);
  }, []);
  return {
    decided: record !== null,
    attribution: record?.attribution === true,
    decidedAt: record?.decidedAt ?? null,
    setConsent,
    openPreferences: openConsentPreferences,
  };
}
