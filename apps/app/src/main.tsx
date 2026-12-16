import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Analytics } from '@vercel/analytics/react';
import '@moveguard/ui/styles/fonts.css';
import '@moveguard/ui/styles/tokens.css';
import '@moveguard/ui/styles/base.css';
import './styles/app.css';
import App from './App';
import { analyticsBeforeSend } from './services/analytics';
import { captureAttribution } from './services/data/attribution';

// utm_* parameters from the landing page: validated into sessionStorage and removed from the address bar before the
// router reads the URL (docs/ARCHITECTURE.md §7). The ?theme= parameter is handled earlier by public/theme-init.js.
try {
  captureAttribution();
} catch {
  // Attribution is optional; a malformed URL must never stop the app from starting.
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
    <Analytics mode={import.meta.env.PROD ? 'production' : 'development'} beforeSend={analyticsBeforeSend} />
  </StrictMode>,
);
