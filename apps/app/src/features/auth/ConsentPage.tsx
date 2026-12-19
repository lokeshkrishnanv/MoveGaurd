import { useState } from 'react';
import { ActivityIcon, Banner, Button, InfoIcon, LockIcon, MicIcon } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { LandingLink } from '../../components/LandingLink';
import { PRIVACY_VERSION } from '../../config';
import { useAuth } from '../../services/auth';
import { acceptanceNow } from '../../services/auth/consent';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';

const VERSION_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function versionDate(version: string): string {
  const time = Date.parse(`${version}T00:00:00Z`);
  return Number.isNaN(time) ? version : VERSION_DATE.format(time);
}

/**
 * Shown once after the Terms or Privacy Policy changed (services/auth/guards: needsConsent), in both modes.
 * Summarises the change in plain words. "Accept and continue" records the current versions in the profile; the route
 * guard then continues to the page the person was opening. Settings stays open for anyone who would rather download
 * or delete their data first.
 */
export default function ConsentPage() {
  const auth = useAuth();
  const repo = useRepository();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLocal = auth.mode === 'local';

  const accept = async () => {
    const profile = auth.me?.profile;
    if (!profile || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await repo.saveProfile({ ...profile, consents: acceptanceNow() });
      if (auth.applyProfile) auth.applyProfile(saved);
      else await auth.refreshMe();
    } catch (err) {
      setError(userMessage(err, 'We could not save your answer. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app-onboarding">
      {error && (
        <Banner tone="attention" title="Not saved" live>
          {error}
        </Banner>
      )}
      <section className="app-onboarding__screen" aria-labelledby="consent-title">
        <p className="mg-eyebrow app-onboarding__eyebrow">Privacy Policy updated {versionDate(PRIVACY_VERSION)}</p>
        <h1 id="consent-title" className="mg-display-m">
          Please review what changed.
        </h1>
        <p className="mg-body-l">
          The Privacy Policy now describes every way information can leave this device. Here is a short summary. Accept it to
          continue, or review your data in Settings first.
        </p>
        <ul className="app-onboarding__facts">
          <li>
            <LockIcon size={22} />
            <div>
              <h2 className="mg-title">Your data</h2>
              <p>
                {isLocal
                  ? 'Your profile, assessments and routines are still stored only in this browser on this device.'
                  : 'Your profile and assessments are still stored with your MoveGuard account.'}{' '}
                Camera video never leaves your device and is never stored.
              </p>
            </div>
          </li>
          <li>
            <InfoIcon size={22} />
            <div>
              <h2 className="mg-title">AI coach (optional)</h2>
              <p>
                Only when you press Explain or Ask on a results page, a summary of that assessment and your question are sent
                through MoveGuard&apos;s server to Google Gemini. Listen sends the coach&apos;s text to ElevenLabs. Your video,
                body landmarks and name are never sent, and MoveGuard&apos;s server does not store these requests.
              </p>
            </div>
          </li>
          <li>
            <MicIcon size={22} />
            <div>
              <h2 className="mg-title">Voice commands (optional)</h2>
              <p>
                Your browser&apos;s speech recognition listens for a few seconds after each press. Some browsers send that
                short recording to their own speech service; MoveGuard asks before using one.
              </p>
            </div>
          </li>
          <li>
            <ActivityIcon size={22} />
            <div>
              <h2 className="mg-title">Page visits</h2>
              <p>Counted anonymously, without cookies, with Vercel Web Analytics.</p>
            </div>
          </li>
        </ul>
        <p className="mg-body-s mg-muted app-onboarding__consent">
          By continuing you accept the{' '}
          <LandingLink path="/terms" newTab>
            Terms
          </LandingLink>{' '}
          and the{' '}
          <LandingLink path="/privacy" newTab>
            Privacy Policy
          </LandingLink>
          . MoveGuard is a movement screening tool, not a medical diagnosis.
        </p>
        <div className="app-onboarding__actions">
          <ButtonLink to="/settings" variant="ghost">
            Review my data in Settings
          </ButtonLink>
          <Button onClick={() => void accept()} loading={saving} loadingText="Saving">
            Accept and continue
          </Button>
        </div>
      </section>
    </div>
  );
}
