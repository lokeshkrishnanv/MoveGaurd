/**
 * Model lab (development only, served by the Vite dev server at /model-lab.html; not part of the
 * production build, whose only input is index.html).
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/atkinson-hyperlegible-mono';
import './lab.css';
import { LabApp } from './LabApp';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <LabApp />
    </StrictMode>,
  );
}
