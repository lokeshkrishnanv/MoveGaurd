/** Final call to action. */
import { useRef } from 'react';
import { CTA } from './content';
import { AppLinkButton } from './AppLinkButton';
import { useReveal } from '../lib/motion';

export function FinalCta() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  return (
    <section className="lp-section lp-cta" aria-labelledby="cta-title" ref={root}>
      <div className="lp-container lp-cta__inner">
        <h2 id="cta-title" className="lp-cta__title" data-reveal-words>
          {CTA.title}
        </h2>
        <div className="lp-cta__side" data-reveal>
          <p className="lp-body-l">{CTA.text}</p>
          <AppLinkButton size="lg">{CTA.action}</AppLinkButton>
          <p className="lp-cta__note">No account needed. Your data stays on your device.</p>
        </div>
      </div>
    </section>
  );
}
