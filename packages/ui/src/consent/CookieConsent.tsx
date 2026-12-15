/**
 * Cookie consent: an unobtrusive, non-modal banner (it never traps focus) shown until the visitor chooses
 * "Essential only" or "Allow attribution", plus a preferences dialog with the two categories. Both choices have the
 * same visual weight. Mount it once near the root of each site; `openConsentPreferences()` (e.g. a footer
 * "Cookie preferences" link) opens the dialog at any time so the choice can be changed or withdrawn.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { Switch } from '../components/Switch';
import { cx } from '../components/internal/cx';
import { focusTarget } from '../components/internal/focus';
import { CONSENT_COPY } from './consentCopy';
import { CONSENT_OPEN_EVENT, getConsent } from './consentStore';
import { useConsent } from './useConsent';
import './CookieConsent.css';

export interface CookieConsentProps {
  /** Privacy policy URL. When given, the banner and the dialog link to it. */
  privacyHref?: string;
  /**
   * Element that receives keyboard focus when the banner closes while it had focus and nothing else can take it
   * (default "main", the skip-link target).
   */
  focusFallbackId?: string;
  className?: string;
}

export function CookieConsent({ privacyHref, focusFallbackId = 'main', className }: CookieConsentProps) {
  const { decided, attribution, setConsent } = useConsent();
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [draftAttribution, setDraftAttribution] = useState(attribution);
  const bannerRef = useRef<HTMLElement>(null);
  const checkFocus = useRef(false);
  const titleId = `mg-consent-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-title`;

  const openPreferences = () => {
    setDraftAttribution(getConsent()?.attribution === true);
    setPreferencesOpen(true);
  };
  const openRef = useRef(openPreferences);
  openRef.current = openPreferences;

  // openConsentPreferences() from anywhere on the page (footer link, settings screen).
  useEffect(() => {
    const onOpen = () => openRef.current();
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, []);

  // After the banner disappears or the dialog closes, keep keyboard focus on the page instead of losing it.
  useEffect(() => {
    if (!checkFocus.current || preferencesOpen) return;
    checkFocus.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const fallback = document.getElementById(focusFallbackId);
    if (fallback) focusTarget(fallback, true);
  });

  const choose = (allow: boolean) => {
    checkFocus.current = Boolean(bannerRef.current?.contains(document.activeElement));
    setConsent({ attribution: allow });
  };

  const closePreferences = () => {
    checkFocus.current = true;
    setPreferencesOpen(false);
  };

  const savePreferences = () => {
    setConsent({ attribution: draftAttribution });
    closePreferences();
  };

  return (
    <>
      {!decided && (
        <section ref={bannerRef} className={cx('mg-consent', className)} aria-labelledby={titleId}>
          <div className="mg-consent__text">
            <h2 id={titleId} className="mg-consent__title">
              {CONSENT_COPY.bannerTitle}
            </h2>
            <p className="mg-consent__body">
              <span className="mg-consent__body-long">{CONSENT_COPY.bannerBody}</span>
              <span className="mg-consent__body-short">{CONSENT_COPY.bannerBodyShort}</span>
              {privacyHref && (
                <>
                  {' '}
                  <a href={privacyHref}>Privacy policy</a>
                </>
              )}
            </p>
          </div>
          <div className="mg-consent__actions">
            <Button variant="secondary" size="sm" onClick={() => choose(false)}>
              Essential only
            </Button>
            <Button variant="secondary" size="sm" onClick={() => choose(true)}>
              Allow attribution
            </Button>
            <Button variant="ghost" size="sm" onClick={openPreferences}>
              Preferences
            </Button>
          </div>
        </section>
      )}
      <Dialog
        open={preferencesOpen}
        onClose={closePreferences}
        title={CONSENT_COPY.dialogTitle}
        description={CONSENT_COPY.dialogDescription}
        className="mg-consent-dialog"
        footer={
          <>
            <Button variant="secondary" onClick={closePreferences}>
              Cancel
            </Button>
            <Button onClick={savePreferences}>Save preferences</Button>
          </>
        }
      >
        <ul className="mg-consent-categories">
          <li className="mg-consent-category">
            <Switch label="Essential" description={CONSENT_COPY.essential} checked disabled showState />
          </li>
          <li className="mg-consent-category">
            <Switch
              label="Attribution"
              description={CONSENT_COPY.attribution}
              checked={draftAttribution}
              onCheckedChange={setDraftAttribution}
              showState
            />
          </li>
        </ul>
        {privacyHref && (
          <p className="mg-consent-dialog__policy">
            <a href={privacyHref}>Read the privacy policy</a>
          </p>
        )}
      </Dialog>
    </>
  );
}
