/** Root tree: router and site shell inside a last-resort error boundary, plus cookieless page-view analytics. */
import { useLayoutEffect } from 'react';
import { BrowserRouter } from 'react-router';
import { Analytics } from '@vercel/analytics/react';
import { ErrorBoundary } from '@moveguard/ui';
import App from './App';
import CrashPage from './pages/CrashPage';
import { analyticsBeforeSend } from './lib/analytics';
import { completeShellHandover } from './prerender/handover';

export function Root() {
  // After the first commit has replaced the build's static page, before it is painted: focus, markers (handover.ts).
  useLayoutEffect(() => completeShellHandover(), []);
  return (
    <>
      <ErrorBoundary fallback={() => <CrashPage />}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ErrorBoundary>
      {/* Only Vercel builds serve the analytics script (/_vercel/insights); elsewhere it would be a 404. */}
      {import.meta.env.VITE_VERCEL_ANALYTICS === 'true' && (
        <ErrorBoundary fallback={() => null}>
          <Analytics mode="production" beforeSend={analyticsBeforeSend} />
        </ErrorBoundary>
      )}
    </>
  );
}
