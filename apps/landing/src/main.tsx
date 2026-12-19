import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@moveguard/ui/styles/fonts.css';
import '@moveguard/ui/styles/tokens.css';
import '@moveguard/ui/styles/base.css';
import './styles/landing.css';
import './styles/sections.css';
import './styles/legal.css';
import './prerender/shell.css';
import { Root } from './Root';
import { beginShellHandover } from './prerender/handover';

// A production build puts a static page of the route in #root (src/prerender), painted before this script runs.
// createRoot, not hydrateRoot: the static page is a lighter copy of the first render, not identical markup, and
// createRoot's first commit replaces it in one step. Root completes the hand-over (prerender/handover.ts).
const container = document.getElementById('root')!;
beginShellHandover(container);
createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
