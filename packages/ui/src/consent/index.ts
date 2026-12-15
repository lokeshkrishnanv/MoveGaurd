// Cookie consent (owned by the ui-components agent). Mount <CookieConsent> once per site; read the choice with
// useConsent() in React or getConsent()/hasAttributionConsent() elsewhere, and listen for `consentchange`.
export { CookieConsent } from './CookieConsent';
export type { CookieConsentProps } from './CookieConsent';
export { useConsent } from './useConsent';
export type { UseConsentResult } from './useConsent';
export {
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  CONSENT_CHANGE_EVENT,
  getConsent,
  hasAttributionConsent,
  setConsent,
  clearConsent,
  subscribeConsent,
  openConsentPreferences,
} from './consentStore';
export type { ConsentRecord, ConsentChoice, ConsentChangeDetail } from './consentStore';
