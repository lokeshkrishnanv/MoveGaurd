/** About: what MoveGuard is, who it is for, the improvement cycle and the honest development status. */
import { useRef } from 'react';
import { AUDIENCES, CYCLE, SECTIONS } from './content';
import { useReveal } from '../lib/motion';

export function About() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const s = SECTIONS.about;
  return (
    <section id={s.id} className="lp-section lp-about" aria-labelledby="about-title" ref={root}>
      <div className="lp-container lp-about__grid">
        <header className="lp-about__head">
          <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
          <h2 id="about-title" className="lp-h2">
            {s.title}
          </h2>
          <p className="lp-body-l">
            MoveGuard is a camera-based movement-screening tool. It measures how you land, squat and run, explains the patterns it sees in plain
            language and suggests exercises to work on them, then helps you re-test to see whether anything changed.
          </p>
        </header>

        <div className="lp-about__who" data-reveal>
          <h3 className="lp-about__subhead mg-eyebrow">Who it is for</h3>
          <ul className="lp-about__audiences">
            {AUDIENCES.map((a) => (
              <li key={a.title}>
                <strong>{a.title}</strong> {a.text}
              </li>
            ))}
          </ul>
        </div>

        <div className="lp-about__cycle-wrap" data-reveal>
          <h3 className="lp-about__subhead mg-eyebrow">The improvement cycle</h3>
          <ol className="lp-about__cycle" aria-label="Improvement cycle">
            {CYCLE.map((step, i) => (
              <li key={step}>
                <span className="lp-about__cycle-num mg-data" aria-hidden="true">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
          <p className="lp-about__cycle-note">After tracking your progress, the cycle starts again with your next scan.</p>
        </div>

        <div className="lp-about__notes">
          <div className="lp-about__note" data-reveal>
            <h3 className="lp-about__note-title">Screening, not diagnosis</h3>
            <p>
              MoveGuard describes movement patterns. It does not diagnose injuries or conditions, and it does not tell you your chance of getting
              injured. If you have pain, see a qualified healthcare professional.
            </p>
          </div>
          <div className="lp-about__note" data-reveal={1}>
            <h3 className="lp-about__note-title">Where development stands</h3>
            <p>
              The score currently comes from a development heuristic with engineering-default thresholds that are not clinically validated. A trained
              model will replace it only after person-level evaluation and calibration, and no accuracy is claimed before then. The exercise library
              is pending clinical review.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
