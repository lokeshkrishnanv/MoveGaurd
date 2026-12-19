/**
 * The hero of the build-time static page: HeroContent's State A layer as Hero renders it on mount (default
 * variation, analysis view off, the 3D object still loading), with the same markup, classes and copy (hero/copy.ts,
 * hero/variations.ts), so React's first render replaces it in place. Server-safe: no three.js, no browser APIs.
 *
 * At rest the pendulum line hangs straight down through the centre of the object zone and the hero shows State B
 * (the analysis palette) to its right. Hero.tsx measures the layout and writes that wipe as a clip-path before its
 * first paint; the static page draws the same region in CSS (prerender/shell.css) with a State B patch and State B
 * twins of the figure label and the variation block, so the swap shows no change.
 */
import type { ReactNode } from 'react';
import { Button } from '@moveguard/ui';
import { appLink } from '../config';
import { HERO_COPY, STATEMENTS, figureLabel } from '../hero/copy';
import { TITLE_ID } from '../hero/HeroContent';
import { VariationSelector } from '../hero/VariationSelector';
import { DEFAULT_VARIATION, getVariation, HERO_VARIATIONS } from '../hero/variations';

/** Classes that give an element State B's palette (the layer's custom properties) without its layer geometry. */
const STATE_B = 'mg-hero__layer mg-hero__layer--b lp-shell-b';

function Figure({ twin = false }: { twin?: boolean }) {
  const fig = figureLabel(getVariation(DEFAULT_VARIATION));
  return (
    <p className={twin ? `mg-hero__figure ${STATE_B} lp-shell-twin` : 'mg-hero__figure'} aria-hidden={twin || undefined}>
      <span className="mg-hero__figure-index">{fig.index}</span>
      <span className="mg-hero__figure-kind">{fig.kind}</span>
      <span className="mg-hero__figure-note">{fig.note}</span>
    </p>
  );
}

/** The 01 to 08 selector, the caption of the default variation and the object controls. */
function Variation({ twin = false }: { twin?: boolean }) {
  const shown = getVariation(DEFAULT_VARIATION);
  // The selector and the controls need JavaScript: inert until React takes over. The caption is plain text.
  const selector = <VariationSelector selected={DEFAULT_VARIATION} interactive={false} />;
  const body: ReactNode = (
    <>
      {twin ? selector : <div inert>{selector}</div>}
      <div className="mg-hero__caption">
        <div className="mg-hero__caption-stack">
          {HERO_VARIATIONS.map((v) => {
            const current = v.id === shown.id;
            return (
              <div key={v.id} className="mg-hero__caption-item" data-current={current ? '' : undefined} aria-hidden={current ? undefined : true}>
                <p className="mg-hero__caption-name mg-eyebrow">
                  <span className="mg-hero__caption-index">{v.index}</span> {v.name}
                </p>
                <p className="mg-hero__caption-headline">{v.headline}</p>
                <p className="mg-hero__caption-text">{v.text}</p>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mg-hero__controls" inert={twin ? undefined : true}>
        {/* Push waits for the 3D model (aria-disabled, as on mount): the same muted look. */}
        <button type="button" className="mg-hero__control" aria-disabled="true">
          <svg className="mg-hero__control-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 3v9" />
            <circle cx="12" cy="16" r="4" />
            <path d="M3 16h3M18 16h3" />
          </svg>
          {HERO_COPY.pushLabel}
        </button>
        <button type="button" className="mg-hero__control mg-hero__control--toggle" aria-pressed="false">
          <span className="mg-hero__toggle-mark" aria-hidden="true" />
          {HERO_COPY.analysisToggle}
        </button>
      </div>
    </>
  );
  return twin ? (
    <div className={`mg-hero__variation ${STATE_B} lp-shell-twin`} aria-hidden="true" inert>
      {body}
    </div>
  ) : (
    <div className="mg-hero__variation">{body}</div>
  );
}

export function ShellHero() {
  return (
    <section id="home" className="mg-hero" aria-labelledby={TITLE_ID} data-variation={DEFAULT_VARIATION}>
      <div className="mg-hero__layer mg-hero__layer--a">
        <div className="mg-hero__inner">
          <div className="mg-hero__copy">
            <div className="mg-hero__intro">
              <p className="mg-hero__eyebrow mg-eyebrow">
                <span className="mg-hero__rule" aria-hidden="true" />
                {HERO_COPY.eyebrow}
              </p>
              <h1 className="mg-hero__title" id={TITLE_ID}>
                {HERO_COPY.title}
              </h1>
            </div>
            <div className="mg-hero__lead">
              <p className="mg-hero__lead-text">{HERO_COPY.lead}</p>
              <div className="mg-hero__ctas">
                <Button href={appLink('/')} variant="primary" size="lg">
                  {HERO_COPY.primaryCta}
                </Button>
                <Button href={`#${HERO_COPY.explainerId}`} variant="secondary" size="lg">
                  {HERO_COPY.secondaryCta}
                </Button>
              </div>
            </div>
            <div className="mg-hero__statement">
              <p className="mg-hero__statement-label mg-eyebrow">{STATEMENTS.a.label}</p>
              <p className="mg-hero__statement-headline">{STATEMENTS.a.headline}</p>
              <p className="mg-hero__statement-text">{STATEMENTS.a.text}</p>
              {/* As in HeroContent: the State B statement, read after State A's. */}
              <div className="mg-visually-hidden">
                <p>{STATEMENTS.b.label}</p>
                <p>{STATEMENTS.b.headline}</p>
                <p>{STATEMENTS.b.text}</p>
              </div>
            </div>
          </div>
          <div className="mg-hero__aside">
            <div className={`${STATE_B} lp-shell-patch`} aria-hidden="true" />
            <Figure />
            <div className="mg-hero__stage" aria-hidden="true" />
            <Variation />
            <Figure twin />
            <Variation twin />
          </div>
        </div>
      </div>
    </section>
  );
}
