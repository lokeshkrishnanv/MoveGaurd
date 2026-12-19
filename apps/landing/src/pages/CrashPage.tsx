/**
 * Last-resort page, shown by the root error boundary when the site shell itself fails to render. It uses no router
 * hooks and no site state: plain links, a reload button and the logo.
 */
import { Button, Logo } from '@moveguard/ui';
import { APP_URL } from '../config';

export default function CrashPage() {
  return (
    <main id="main" className="lp-crash" aria-labelledby="crash-title">
      <div className="lp-container lp-crash__inner">
        <a href="/" className="lp-crash__logo" aria-label="MoveGuard home">
          <Logo variant="lockup" size={30} decorative />
        </a>
        <h1 id="crash-title" className="lp-crash__title">
          This page could not be displayed.
        </h1>
        <p className="lp-body-l">Something on the MoveGuard website stopped working. Reloading the page usually fixes it.</p>
        <div className="lp-crash__actions">
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          <a href="/">Go to the home page</a>
          <a href={APP_URL}>Open the app</a>
        </div>
      </div>
    </main>
  );
}
