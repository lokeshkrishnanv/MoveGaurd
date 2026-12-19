import { useState } from 'react';
import { Banner, Button } from '@moveguard/ui';
import { PageMessage } from '../../components/PageMessage';
import { useAuth } from '../../services/auth';
import { clearDeviceDataDeletedNote, wasDeviceDataDeleted } from '../../services/data/deviceData';
import { userMessage } from '../../services/data/userMessage';

/**
 * Device-only mode start screen. There is no gate: on a first visit the device profile is created silently and this
 * screen never appears. It is shown only when the profile is not active: browser storage failed, the person signed
 * out of the device profile, or they just deleted all their data. Once the profile starts, the route guard moves on.
 */
export default function WelcomeLocalPage() {
  const auth = useAuth();
  const [deleted] = useState(wasDeviceDataDeleted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await auth.startLocalProfile();
      clearDeviceDataDeletedNote();
    } catch (err) {
      setError(userMessage(err));
      setBusy(false);
    }
  };

  const action = (label: string) => (
    <Button onClick={() => void start()} loading={busy} loadingText="Starting">
      {label}
    </Button>
  );

  let content;
  if (auth.initError) {
    content = (
      <PageMessage eyebrow="On this device only" title="MoveGuard cannot store data in this browser" actions={action('Try again')}>
        <p>{auth.initError}</p>
        <p>Try a normal (not private) window, or allow site data for this page, then try again.</p>
      </PageMessage>
    );
  } else if (deleted) {
    content = (
      <PageMessage eyebrow="Data deleted" title="Your MoveGuard data was deleted from this device" actions={action('Start again')}>
        <p>Your profile, assessments, routines and saved sessions are gone. Only your theme choice is kept.</p>
        <p>You can start again with a fresh profile whenever you like.</p>
      </PageMessage>
    );
  } else {
    content = (
      <PageMessage eyebrow="On this device only" title="Welcome back to MoveGuard" actions={action('Continue')}>
        <p>MoveGuard keeps your profile, assessments and routines in this browser, with no account or server copy.</p>
        <p>
          The optional AI coach on results pages sends a summary of an assessment to Google Gemini, through MoveGuard&apos;s
          server, only when you ask it to.
        </p>
      </PageMessage>
    );
  }

  return (
    <div className="app-welcome">
      {content}
      {error && (
        <Banner tone="attention" title="Could not start" live>
          {error}
        </Banner>
      )}
    </div>
  );
}
