import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@moveguard/ui/styles/fonts.css';
import '@moveguard/ui/styles/tokens.css';
import '@moveguard/ui/styles/base.css';
import './styles/landing.css';
import './styles/sections.css';
import './styles/legal.css';
import { Root } from './Root';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
