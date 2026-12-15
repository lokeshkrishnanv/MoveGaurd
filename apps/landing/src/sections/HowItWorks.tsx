/** "How it works": six steps on a stepped vertical rail, each with a small purposeful glyph. */
import { useRef, type ReactNode } from 'react';
import { HOW_STEPS, SECTIONS } from './content';
import { useReveal } from '../lib/motion';

const GLYPHS: readonly ReactNode[] = [
  // 1. camera on a stand with a framing bracket
  <svg key="1" viewBox="0 0 64 64" aria-hidden="true">
    <rect x="22" y="10" width="20" height="30" rx="3" className="lp-glyph__solid" />
    <circle cx="32" cy="17" r="2" className="lp-glyph__accent" />
    <line x1="32" y1="40" x2="32" y2="56" />
    <line x1="22" y1="56" x2="42" y2="56" />
    <path d="M8 8 h6 M8 8 v6 M56 8 h-6 M56 8 v6 M8 56 h6 M8 56 v-6 M56 56 h-6 M56 56 v-6" />
  </svg>,
  // 2. guided movement: squat path
  <svg key="2" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M12 14 C 20 14 24 40 32 40 C 40 40 44 14 52 14" className="lp-glyph__accent-line" />
    <circle cx="32" cy="40" r="3" className="lp-glyph__accent" />
    <line x1="8" y1="54" x2="56" y2="54" />
  </svg>,
  // 3. tracked keypoints
  <svg key="3" viewBox="0 0 64 64" aria-hidden="true">
    <polyline points="32,10 32,30 24,44 26,58" />
    <polyline points="32,30 40,44 38,58" />
    <polyline points="20,22 32,16 44,22" />
    {[
      [32, 10],
      [32, 30],
      [24, 44],
      [26, 58],
      [40, 44],
      [38, 58],
      [20, 22],
      [44, 22],
    ].map(([x, y]) => (
      <circle key={`${x}-${y}`} cx={x} cy={y} r="2.6" className="lp-glyph__accent" />
    ))}
  </svg>,
  // 4. review: dial
  <svg key="4" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M12 44 A 22 22 0 1 1 52 44" />
    <path d="M12 44 A 22 22 0 0 1 24 18" className="lp-glyph__accent-line" />
    <line x1="32" y1="38" x2="22" y2="24" />
    <circle cx="32" cy="38" r="2.5" className="lp-glyph__solid" />
  </svg>,
  // 5. corrective routine: list with ticks
  <svg key="5" viewBox="0 0 64 64" aria-hidden="true">
    <line x1="24" y1="18" x2="52" y2="18" />
    <line x1="24" y1="32" x2="52" y2="32" />
    <line x1="24" y1="46" x2="44" y2="46" />
    <rect x="10" y="13" width="8" height="8" className="lp-glyph__accent" />
    <rect x="10" y="27" width="8" height="8" className="lp-glyph__accent" />
    <rect x="10" y="41" width="8" height="8" />
  </svg>,
  // 6. re-test: trend against baseline
  <svg key="6" viewBox="0 0 64 64" aria-hidden="true">
    <line x1="8" y1="40" x2="56" y2="40" strokeDasharray="3 3" />
    <polyline points="8,24 20,30 32,36 44,44 56,48" className="lp-glyph__accent-line" />
    <circle cx="8" cy="24" r="2.5" className="lp-glyph__solid" />
    <circle cx="56" cy="48" r="2.5" className="lp-glyph__accent" />
  </svg>,
];

export function HowItWorks() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const s = SECTIONS.how;
  return (
    <section id={s.id} className="lp-section lp-how" aria-labelledby="how-title" ref={root}>
      <div className="lp-container lp-how__grid">
        <header className="lp-how__head">
          <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
          <h2 id="how-title" className="lp-h2">
            {s.title}
          </h2>
          <p className="lp-body-l lp-how__intro">An assessment takes a few minutes. You need a camera, some floor space and good light.</p>
        </header>
        <ol className="lp-how__steps">
          {HOW_STEPS.map((step, i) => (
            <li key={step.title} className="lp-how__step" style={{ ['--step' as string]: i }} data-reveal>
              <span className="lp-how__num" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="lp-glyph">{GLYPHS[i]}</span>
              <div className="lp-how__copy">
                <h3 className="lp-how__title">
                  <span className="mg-visually-hidden">Step {i + 1}: </span>
                  {step.title}
                </h3>
                <p className="lp-how__text">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
