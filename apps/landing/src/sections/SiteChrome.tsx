/** Small site-wide pieces: floating contact (only when configured) and the first-load screen. */
import { useEffect, useState } from 'react';
import { LoadingScreen } from '@moveguard/ui';
import { SUPPORT_EMAIL } from '../config';
import { prefersReducedMotion } from '../lib/scroll';

export function FloatingContact() {
  if (!SUPPORT_EMAIL) return null;
  return (
    <a className="lp-float-contact" href={`mailto:${SUPPORT_EMAIL}`}>
      Contact support
      <span className="mg-visually-hidden"> by email ({SUPPORT_EMAIL})</span>
    </a>
  );
}

const MAX_WAIT_MS = 2500;
const HERO_GRACE_MS = 900;

/** Resolves when fonts are ready and the hero has painted a canvas (or after a short grace period). */
function waitForFirstFrame(signal: { cancelled: boolean }): Promise<void> {
  const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.ready.then(() => undefined) : Promise.resolve();
  const hero = new Promise<void>((resolve) => {
    const start = performance.now();
    const check = () => {
      if (signal.cancelled) return resolve();
      const canvas = document.querySelector('#home canvas');
      if (canvas || performance.now() - start > HERO_GRACE_MS) {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        return;
      }
      requestAnimationFrame(check);
    };
    check();
  });
  return Promise.all([fonts, hero]).then(() => undefined);
}

/**
 * Lightweight first-load screen (brand mark, no percentages). Shown at most 2.5 s, only on the first page view,
 * skipped under reduced motion. Content underneath is already rendered and readable by assistive technology.
 */
export function FirstLoadScreen() {
  const [phase, setPhase] = useState<'show' | 'leaving' | 'done'>(() => (prefersReducedMotion() ? 'done' : 'show'));

  useEffect(() => {
    if (phase !== 'show') return;
    const signal = { cancelled: false };
    const finish = () => setPhase((p) => (p === 'show' ? 'leaving' : p));
    const timer = window.setTimeout(finish, MAX_WAIT_MS);
    waitForFirstFrame(signal).then(finish, finish);
    return () => {
      signal.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    const timer = window.setTimeout(() => setPhase('done'), 360);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'done') return null;
  return (
    <div className="lp-first-load" data-phase={phase} aria-hidden="true">
      <LoadingScreen fullscreen status="Loading MoveGuard" />
    </div>
  );
}
