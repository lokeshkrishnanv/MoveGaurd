import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Analytics } from '@vercel/analytics/react';
import '@moveguard/ui/styles/fonts.css';
import '@moveguard/ui/styles/tokens.css';
import '@moveguard/ui/styles/base.css';
import './styles/app.css';
import App from './App';
import { captureShareLink } from './features/clinician/claimToken';
import { analyticsBeforeSend } from './services/analytics';
import { captureAttribution } from './services/data/attribution';
import { registerServiceWorker } from './services/offline';

// utm_* parameters from the landing page: recorded in sessionStorage only when the landing site marked them as
// consented (mg_attr=1), and removed from the address bar together with the marker before the router reads the URL
// (docs/ARCHITECTURE.md §7). The ?theme= parameter is handled earlier by public/theme-init.js.
try {
  captureAttribution();
} catch {
  // Attribution is optional; a malformed URL must never stop the app from starting.
}

// A shared-passport link (/shared#<token>): the token moves into memory and leaves the address bar before any route
// guard can copy the location into history.state (features/clinician/claimToken.ts).
try {
  captureShareLink();
} catch {
  // The claim page then reports "No share link found"; the app still starts.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
    {/* Only Vercel builds serve the analytics script (/_vercel/insights); elsewhere it would be a 404. */}
    {import.meta.env.VITE_VERCEL_ANALYTICS === 'true' && <Analytics mode="production" beforeSend={analyticsBeforeSend} />}
  </StrictMode>,
);

// Offline use after the first visit (src/sw): production builds in secure contexts only, never the Vite dev server.
// Registers after the page has loaded and never throws.
void registerServiceWorker();
