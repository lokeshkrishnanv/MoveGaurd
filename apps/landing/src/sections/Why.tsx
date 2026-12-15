/** "Why MoveGuard": a large editorial statement, numbered marginalia and one explanatory illustration. */
import { useEffect, useRef, useState } from 'react';
import { PoseCanvas, type PoseAnnotation } from '@moveguard/ui';
import { SECTIONS, WHY_POINTS, WHY_STATEMENT } from './content';
import { computeDriftIllustration, type DriftIllustration } from './why/driftIllustration';
import { useNearViewport } from '../lib/scroll';
import { useReveal } from '../lib/motion';

const fmt = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v)}°`);

const FIRST_ANNOTATIONS: readonly PoseAnnotation[] = [
  { kind: 'line', points: [23, 25, 27], tone: 'muted' },
  { kind: 'line', points: [24, 26, 28], tone: 'muted' },
];
const LAST_ANNOTATIONS: readonly PoseAnnotation[] = [
  { kind: 'line', points: [23, 25, 27], tone: 'highlight', dashed: false },
  { kind: 'line', points: [24, 26, 28], tone: 'highlight', dashed: false },
  { kind: 'highlight', landmarks: [25, 26] },
];

function DriftFigure() {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref, '400px');
  const [data, setData] = useState<DriftIllustration | null | undefined>(undefined);
  useEffect(() => {
    if (!near || data !== undefined) return;
    const id = window.setTimeout(() => setData(computeDriftIllustration()), 0);
    return () => window.clearTimeout(id);
  }, [near, data]);

  return (
    <figure className="lp-why__figure" ref={ref}>
      <div className="lp-why__stage">
        {data ? (
          <>
            <PoseCanvas
              className="lp-why__ghost"
              landmarks={data.first.landmarks}
              video={data.video}
              fit="cover"
              layout="fill"
              sideColoring={false}
              detail={false}
              annotations={FIRST_ANNOTATIONS}
              label={`Simulated squat, repetition ${data.first.rep}, at the bottom`}
            />
            <PoseCanvas
              landmarks={data.last.landmarks}
              video={data.video}
              fit="cover"
              layout="fill"
              detail={false}
              annotations={LAST_ANNOTATIONS}
              label={`Simulated squat, repetition ${data.last.rep}, at the bottom, knees further inward`}
            />
            <span className="lp-why__tag">Illustration</span>
          </>
        ) : (
          <span className="lp-why__placeholder">{data === null ? 'Illustration unavailable' : 'Preparing illustration'}</span>
        )}
      </div>
      <figcaption className="lp-why__caption">
        <span className="lp-why__legend">
          <span className="lp-why__swatch lp-why__swatch--ghost" aria-hidden="true" /> Rep 1
          <span className="lp-why__swatch lp-why__swatch--last" aria-hidden="true" /> Rep 8
        </span>
        <span>
          Illustration from simulated movement: the bottom of the first and the eighth squat of one set, overlaid. As the set goes on,
          the knee line moves inward.
        </span>
        {data && (
          <span className="lp-why__readout mg-data">
            Knee-in, rep 1: L {fmt(data.first.kneeIn.left)} · R {fmt(data.first.kneeIn.right)} &nbsp;→&nbsp; rep 8: L {fmt(data.last.kneeIn.left)} · R{' '}
            {fmt(data.last.kneeIn.right)}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function Why() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const s = SECTIONS.why;
  return (
    <section id={s.id} className="lp-section lp-why" aria-labelledby="why-title" ref={root}>
      <div className="lp-container lp-why__grid">
        <header className="lp-why__head">
          <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
          <h2 id="why-title" className="lp-why__title" data-reveal-words>
            {s.title}
          </h2>
          <p className="lp-why__statement" data-reveal>
            {WHY_STATEMENT}
          </p>
        </header>
        <ol className="lp-why__notes">
          {WHY_POINTS.map((pt, i) => (
            <li key={pt.title} className="lp-why__note" data-reveal={i}>
              <span className="lp-why__num mg-data" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="lp-why__note-title">{pt.title}</h3>
              <p className="lp-why__note-text">{pt.text}</p>
            </li>
          ))}
        </ol>
        <DriftFigure />
      </div>
    </section>
  );
}
