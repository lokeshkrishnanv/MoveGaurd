/** Dev-only gallery for charts, pose rendering and icons. Sample data comes from ./samples (gallery only). */
import '../src/styles/fonts.css';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import './gallery.css';
import { StrictMode, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AngleReadout,
  BaselineCompare,
  ConfidenceMeter,
  RISK_SCORE_BANDS,
  RiskBadge,
  ScoreDial,
  Sparkline,
  SymmetryBar,
  TrendChart,
} from '../src/charts';
import { ICON_NAMES, ICONS, MoonIcon, SunIcon } from '../src/icons';
import { PoseCanvas, PoseReplay, drawPose, resolveThemeColors, type PoseAnnotation } from '../src/pose';
import { getStoredTheme, getSystemTheme, setTheme, subscribeTheme, type ThemeName } from '../src/theme';
import {
  FRONTAL_VIDEO,
  SAGITTAL_VIDEO,
  annotateFrontal,
  baselineItems,
  emptyTrend,
  frontalPose,
  kneeTrend,
  riskTrend,
  sagittalPose,
  sampleSquatReplay,
  sparkCadence,
  sparkScores,
} from './samples';

setTheme(getStoredTheme() ?? getSystemTheme(), { animate: false, persist: false });

const deg = (v: number) => `${v.toFixed(1)}°`;
const score = (v: number) => String(Math.round(v));
const isoish = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="g-section" id={id} aria-labelledby={`${id}-title`}>
      <header>
        <h2 id={`${id}-title`}>{title}</h2>
        {intro && <p>{intro}</p>}
      </header>
      <div className="g-body">{children}</div>
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="g-label">{children}</p>;
}

function useDrawPoseBenchmark(): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const frames = sampleSquatReplay().landmarks.filter((f): f is number[] => !!f);
    const colors = resolveThemeColors(document.documentElement);
    const annotations: PoseAnnotation[] = [
      { kind: 'angle', vertex: 25, from: 23, to: 27 },
      { kind: 'line', points: [24, 26, 28] },
      { kind: 'highlight', landmarks: [25] },
    ];
    const opts = { rect: { x: 0, y: 0, width: 640, height: 480 }, source: FRONTAL_VIDEO, colors, annotations };
    for (let i = 0; i < 60; i++) drawPose(ctx, frames[i % frames.length], opts);
    const runs = 600;
    const start = performance.now();
    for (let i = 0; i < runs; i++) {
      ctx.clearRect(0, 0, 640, 480);
      drawPose(ctx, frames[i % frames.length], opts);
    }
    const avg = (performance.now() - start) / runs;
    (window as unknown as { __mgDrawPoseMs: number }).__mgDrawPoseMs = avg;
    setMs(avg);
  }, []);
  return ms;
}

function App() {
  const [theme, setThemeState] = useState<ThemeName>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  useEffect(() => subscribeTheme(setThemeState), []);
  const replay = useMemo(() => sampleSquatReplay(), []);
  const bench = useDrawPoseBenchmark();

  const frontalBottom = useMemo(() => frontalPose({ depth: 1, valgusL: 0.017, valgusR: 0.003 }), []);
  const frontalLowVis = useMemo(
    () => frontalPose({ depth: 0.55, valgusL: 0.012, visibility: (i) => (i === 16 || i === 14 || i === 18 || i === 20 || i === 22 ? 0.25 : 0.97) }),
    [],
  );
  const sagittal = useMemo(() => sagittalPose(0.92), []);
  const sagittalAnnotations: PoseAnnotation[] = [
    { kind: 'angle', vertex: 25, from: 23, to: 27, tone: 'highlight' },
    { kind: 'angle', vertex: 23, from: 11, to: 25, tone: 'bone' },
    { kind: 'label', landmark: 25, text: 'L knee', placement: 'right' },
    { kind: 'guide', y: 0.912, label: 'Floor' },
  ];

  return (
    <main className="g">
      <header className="g-head">
        <div>
          <p className="mg-eyebrow">MoveGuard · packages/ui · development gallery</p>
          <h1 className="mg-display-m">Charts, pose rendering and icons</h1>
          <p className="g-note">
            Sample data for this gallery only. None of these numbers or poses are real measurements.
          </p>
        </div>
        <button
          type="button"
          className="g-theme"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark', { persist: false })}
        >
          {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        </button>
      </header>

      <Section id="score" title="Score dial" intro="0–100 with the category shape and label. Not-scored states use a dashed ring and never show a number.">
        <div className="g-row g-row--dials">
          <ScoreDial score={24} category="low" source="heuristic-dev" size={180} />
          <ScoreDial score={47} category="moderate" source="heuristic-dev" size={180} />
          <ScoreDial score={71} category="elevated" source="model" modelVersion="0.3" size={180} />
          <ScoreDial status="retake_required" source="heuristic-dev" size={180} description="Tracking confidence was too low." />
          <ScoreDial status="unavailable" size={180} />
        </div>
      </Section>

      <Section id="badges" title="Risk badge and confidence" intro="Shape + word label, never colour alone. Confidence: filled segments, word and percentage.">
        <div className="g-stack">
          <div>
            <Label>Compact</Label>
            <div className="g-row g-row--tight">
              <RiskBadge category="low" />
              <RiskBadge category="moderate" />
              <RiskBadge category="elevated" />
              <RiskBadge status="retake_required" />
              <RiskBadge status="unavailable" />
            </div>
          </div>
          <div>
            <Label>Large, with score</Label>
            <div className="g-row g-row--tight">
              <RiskBadge category="low" score={24} size="large" />
              <RiskBadge category="moderate" score={47} size="large" />
              <RiskBadge category="elevated" score={71} size="large" />
              <RiskBadge status="retake_required" size="large" />
            </div>
          </div>
          <div>
            <Label>Confidence</Label>
            <div className="g-row">
              <ConfidenceMeter level="high" value={0.86} />
              <ConfidenceMeter level="medium" value={0.68} />
              <ConfidenceMeter level="low" value={0.41} />
              <ConfidenceMeter level="medium" value={0.68} size="compact" showLabel={false} />
            </div>
          </div>
        </div>
      </Section>

      <Section id="trend" title="Trend chart" intro="Missing measurements break the line and are labelled “No data”. Tab into the chart, then use the arrow keys.">
        <div className="g-stack g-stack--wide">
          <TrendChart
            title="Movement risk score"
            showTitle
            series={riskTrend}
            yDomain={[0, 100]}
            bands={RISK_SCORE_BANDS}
            baseline={{ value: 58, label: 'Baseline' }}
            formatValue={score}
            formatDate={isoish}
            yLabel="Score"
            description="Development heuristic (not validated). Lower is better."
          />
          <TrendChart
            title="Knee-in angle at landing"
            showTitle
            series={kneeTrend}
            baseline={{ value: 10, label: 'Your baseline' }}
            formatValue={deg}
            formatDate={isoish}
            yLabel="Degrees"
          />
          <TrendChart title="Running cadence" showTitle series={emptyTrend} emptyMessage="No running assessments yet" height={160} />
        </div>
      </Section>

      <Section id="symmetry" title="Symmetry" intro="Left in sky, right in purple or lavender, always with L and R labels.">
        <div className="g-grid">
          <SymmetryBar label="Landing load distribution" left={46} right={54} />
          <SymmetryBar label="Peak knee-in angle" kind="values" left={12.4} right={4.1} formatValue={deg} />
          <SymmetryBar label="Step time" left={null} right={null} />
        </div>
      </Section>

      <Section id="small" title="Sparkline and angle readout">
        <div className="g-stack">
          <dl className="g-sparks">
            <div>
              <dt>Risk score</dt>
              <dd>
                <Sparkline label="Risk score, last 7 assessments" values={sparkScores} />
                <span className="mg-data">36</span>
              </dd>
            </div>
            <div>
              <dt>Cadence</dt>
              <dd>
                <Sparkline label="Cadence, last 6 runs" values={sparkCadence} tone="secondary" formatValue={(v) => `${v} spm`} />
                <span className="mg-data">168 spm</span>
              </dd>
            </div>
            <div>
              <dt>Trunk lean</dt>
              <dd>
                <Sparkline label="Trunk lean" values={[null, null]} />
              </dd>
            </div>
          </dl>
          <div className="g-row">
            <AngleReadout value={142.4} label="Knee flexion" side="left" note="peak" size="lg" />
            <AngleReadout value={96} label="Hip flexion" />
            <AngleReadout value={8.6} precision={1} label="Knee-in" side="right" size="sm" />
            <AngleReadout value={null} label="Trunk lean" />
          </div>
        </div>
      </Section>

      <Section id="baseline" title="Baseline comparison" intro="Direction comes from the analysis (minimal detectable change), shown with a glyph and a word.">
        <BaselineCompare items={baselineItems} baselineLabel="Baseline · 6 Jul" currentLabel="9 Nov" />
      </Section>

      <Section
        id="pose"
        title="Pose rendering"
        intro={`drawPose: bones in the bone colour, sides coloured, low-visibility landmarks hollow and faded, flagged joints ringed. ${
          bench === null ? '' : `Measured here: ${bench.toFixed(3)} ms per frame (average of 600 draws).`
        }`}
      >
        <div className="g-pose">
          <figure>
            <div className="g-stage">
              <PoseCanvas
                landmarks={frontalBottom}
                video={FRONTAL_VIDEO}
                annotations={annotateFrontal(frontalBottom)}
                showFrame
                label="Sample frontal squat with knee alignment lines"
              />
            </div>
            <figcaption className="g-caption">Frontal · contain · hip-to-ankle axes, knee-in labels, ring past 8°</figcaption>
          </figure>
          <figure>
            <div className="g-stage">
              <PoseCanvas landmarks={sagittal} video={SAGITTAL_VIDEO} annotations={sagittalAnnotations} showFrame label="Sample side-view squat with knee and hip angles" />
            </div>
            <figcaption className="g-caption">Sagittal · angle arcs with mono labels · far side faint</figcaption>
          </figure>
          <figure>
            <div className="g-stage">
              <PoseCanvas landmarks={frontalLowVis} video={FRONTAL_VIDEO} mirrored showFrame label="Sample pose with a low-visibility arm, mirrored" />
            </div>
            <figcaption className="g-caption">Mirrored · right arm below the visibility threshold</figcaption>
          </figure>
          <figure>
            <div className="g-stage g-stage--wide">
              <PoseCanvas
                landmarks={frontalBottom}
                video={FRONTAL_VIDEO}
                fit="cover"
                layout="fill"
                sideColoring={false}
                label="Sample pose in cover mode"
              />
            </div>
            <figcaption className="g-caption">Cover in a 16:9 box (clipped) · single bone colour</figcaption>
          </figure>
        </div>
      </Section>

      <Section id="replay" title="Skeleton replay" intro="Recorded keypoints only. Includes a short tracking dropout and a faded wrist. No autoplay.">
        <PoseReplay
          fps={replay.fps}
          t={replay.t}
          landmarks={replay.landmarks}
          keyFrames={replay.keyFrames}
          video={replay.video}
          annotate={(i) => annotateFrontal(replay.landmarks[i] ?? null)}
          label="Sample skeleton replay of three squats"
        />
      </Section>

      <Section id="icons" title="Icons" intro="Original set: 24 px grid, 1.5 px stroke, square caps, currentColor.">
        <ul className="g-icons" aria-label="Icon set">
          {ICON_NAMES.map((name) => {
            const Icon = ICONS[name];
            return (
              <li key={name} className="g-icon">
                <Icon />
                <Icon size={40} />
                <span>{name}</span>
              </li>
            );
          })}
        </ul>
      </Section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
