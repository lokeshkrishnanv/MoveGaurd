import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles/fonts.css';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import './gallery.css';
import { setConsent } from '../src/consent/index';
import { Gallery } from './Gallery';

// ?consent=essential|attribution pre-records a choice (through the public API) so screenshots can skip the banner.
const seeded = new URLSearchParams(window.location.search).get('consent');
if (seeded === 'essential' || seeded === 'attribution') setConsent({ attribution: seeded === 'attribution' });

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <Gallery />
    </StrictMode>,
  );
}
