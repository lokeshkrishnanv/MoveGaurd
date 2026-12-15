import { useEffect } from 'react';
import { Logo, ThemeToggle } from '@moveguard/ui';
import { PageMessage } from '../../components/PageMessage';
import { missingCloudConfig } from '../../config';

/**
 * Shown for every route when the app has neither cloud configuration nor device-only mode
 * (VITE_ENABLE_LOCAL_DEVICE_MODE=false). Lists the missing variable names only, never values.
 */
export default function SetupRequiredPage() {
  const missing = missingCloudConfig();
  useEffect(() => {
    document.title = 'Setup required · MoveGuard';
  }, []);
  return (
    <div className="app-minimal">
      <header className="app-minimal__bar">
        <span className="app-brand">
          <Logo variant="lockup" size={26} />
        </span>
        <ThemeToggle size="sm" />
      </header>
      <main id="main" className="app-minimal__main">
        <PageMessage eyebrow="Setup required" title="MoveGuard needs to be configured">
          <p>
            This installation has no MoveGuard server configured, and device-only mode is turned off
            (<code className="mg-data">VITE_ENABLE_LOCAL_DEVICE_MODE=false</code>), so it cannot store any data yet.
          </p>
          {missing.length > 0 && (
            <>
              <p>Set these environment variables and rebuild the app:</p>
              <ul className="app-setup__list">
                {missing.map((name) => (
                  <li key={name}>
                    <code className="mg-data">{name}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>To try MoveGuard without a server, remove that setting to allow device-only mode, then rebuild.</p>
        </PageMessage>
      </main>
    </div>
  );
}
