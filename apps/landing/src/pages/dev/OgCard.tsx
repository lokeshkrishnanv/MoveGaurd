/**
 * Dev-only renderers for the social card (1200×630) and the Apple touch icon (180×180), opened from
 * apps/landing/og.html and captured with scripts/shoot.mjs. Not imported by the site.
 */
import { Logo, PoseCanvas, type PoseAnnotation } from '@moveguard/ui';
import { applyFraming, computeDemo, displayFraming } from '../../sections/demo/demoModel';


export function OgCard() {
  const demo = computeDemo('knee-in');
  const frame = demo.peakKneeInFrame ?? 0;
  const raw = demo.replay.landmarks[frame] ?? null;
  const landmarks = raw ? applyFraming(raw, displayFraming([raw], demo.replay.video, 400 / 516, 0.74)) : null;
  const kneeIn = demo.series.kneeInRight[frame] ?? 0;
  const annotations: PoseAnnotation[] = [
    { kind: 'line', points: [23, 25, 27], tone: 'left' },
    { kind: 'line', points: [24, 26, 28], tone: 'right' },
    { kind: 'angle', vertex: 26, from: 24, to: 28, tone: 'highlight', label: `R ${Math.round(kneeIn)}° in` },
    { kind: 'highlight', landmarks: [26] },
  ];
  return (
    <div className="og-card">
      <div className="og-card__copy">
        <Logo variant="lockup" size={44} />
        <p className="og-card__eyebrow">Camera-based movement screening</p>
        <h1 className="og-card__title">Move better. Understand your movement.</h1>
        <p className="og-card__text">Jump landing, squat and running analysis with plain-language results. Your video never leaves your device.</p>
      </div>
      <div className="og-card__figure">
        <PoseCanvas landmarks={landmarks} video={demo.replay.video} fit="cover" layout="fill" annotations={annotations} detail={false} label="Illustration" />
        <span className="og-card__tag">Illustration · simulated skeleton</span>
      </div>
    </div>
  );
}

export function TouchIcon() {
  return (
    <div className="og-icon">
      <Logo variant="mark" size={128} decorative />
    </div>
  );
}
