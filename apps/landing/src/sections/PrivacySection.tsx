/** "Privacy and responsible AI": lab-dark editorial section with a data-flow strip and six principles. */
import { useRef } from 'react';
import { Link } from 'react-router';
import { PRIVACY_POINTS, SECTIONS } from './content';
import { useReveal } from '../lib/motion';

const FLOW: readonly { label: string; where: string; text: string }[] = [
  { label: 'Camera frames', where: 'Your browser', text: 'Analysed in memory, never recorded or uploaded.' },
  { label: '33 keypoints per frame', where: 'Your browser', text: 'Position and visibility of each body landmark.' },
  { label: 'Measurements and results', where: 'This device', text: 'Saved in browser storage until you delete them.' },
];

export function PrivacySection() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const s = SECTIONS.privacy;
  return (
    <section id={s.id} className="lp-section lp-privacy" aria-labelledby="privacy-title" ref={root}>
      <div className="lp-container">
        <div className="lp-privacy__top">
          <header>
            <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
            <h2 id="privacy-title" className="lp-privacy__title" data-reveal-words>
              {s.title}
            </h2>
          </header>
          <div className="lp-privacy__lede">
            <p className="lp-body-l">
              MoveGuard measures movement from body keypoints computed on your device. It never needs a recording of you, and it says how sure it
              is about every result.
            </p>
            <p>
              The current score comes from a development heuristic, labelled as such everywhere, until a trained model has been evaluated and
              validated. No privacy or medical certification is claimed.
            </p>
            <p>
              <Link to="/privacy" className="lp-privacy__link">
                Read the privacy policy
              </Link>
            </p>
          </div>
        </div>

        <ol className="lp-privacy__flow" aria-label="Where your data goes in this device-only version">
          {FLOW.map((f, i) => (
            <li key={f.label} className="lp-privacy__flow-step" data-reveal={i}>
              <span className="lp-privacy__flow-where mg-eyebrow">{f.where}</span>
              <span className="lp-privacy__flow-label">{f.label}</span>
              <span className="lp-privacy__flow-text">{f.text}</span>
            </li>
          ))}
        </ol>

        <dl className="lp-privacy__points">
          {PRIVACY_POINTS.map((pt, i) => (
            <div key={pt.title} className="lp-privacy__point" data-reveal={i % 3}>
              <dt>
                <span className="lp-privacy__num mg-data" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {pt.title}
              </dt>
              <dd>{pt.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
