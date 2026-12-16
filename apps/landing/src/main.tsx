import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Analytics } from '@vercel/analytics/react';
import '@moveguard/ui/styles/fonts.css';
import '@moveguard/ui/styles/tokens.css';
import '@moveguard/ui/styles/base.css';
import './styles/landing.css';
import './styles/sections.css';
import './styles/legal.css';
import App from './App';
import { analyticsBeforeSend } from './lib/analytics';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
    <Analytics mode={import.meta.env.PROD ? 'production' : 'development'} beforeSend={analyticsBeforeSend} />
  </StrictMode>,
);
