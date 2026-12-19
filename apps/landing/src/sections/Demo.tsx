/**
 * Product demonstration: an interactive simulated assessment. Scenarios are synthesised with fixed seeds and
 * analysed lazily (when the section nears the viewport) by the real @moveguard/core code. Everything here is
 * visibly labelled as demonstration data: a note above the scenarios, a "Simulated" tag on the replay, a
 * "Demonstration result" panel title and the score caption.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { findThreshold, type MetricId } from '@moveguard/core';
import {
  AngleReadout,
  ConfidenceMeter,
  InfoIcon,
  PoseReplay,
  ScoreDial,
  Switch,
  SymmetryBar,
  type PoseAnnotation,
} from '@moveguard/ui';
import { SECTIONS } from './content';
import {
  computeDemo,
  DEMO_DATA_LABEL,
  DEMO_SCENARIOS,
  DEMO_SCORE_SOURCE,
  frameAt,
  metric,
  type DemoResult,
  type DemoScenarioId,
} from './demo/demoModel';
import { Timeline } from './demo/Timeline';
import { useNearViewport } from '../lib/scroll';

const DEFAULT_SCENARIO: DemoScenarioId = 'knee-in';
/** Knee-in below this (deg) is within tracking noise of a neutral stance: no arc is drawn. */
const ARC_MIN_DEG = 3;

const fmtIn = (v: number) => (v >= 0 ? `${Math.round(v)}° in` : `${Math.round(-v)}° out`);

/** Visible caption under the demo score: where the score comes from, and that the data is simulated. */
export const DEMO_SCORE_CAPTION = `${DEMO_SCORE_SOURCE} · simulated data`;

function flagThreshold(result: DemoResult): number {
  return findThreshold('knee_in_angle_peak' as MetricId, result.scenario.type)?.concernStart ?? 8;
}

/** Opens on the most telling moment: the strongest knee-in, else the first contact or squat bottom. */
function initialFrameOf(result: DemoResult): number {
  if (result.peakKneeInFrame !== null) return result.peakKneeInFrame;
  const contact = result.replay.keyFrames.find((k) => k.kind === 'initial_contact' || k.kind === 'bottom');
  return contact ? frameAt(result.replay, contact.t) : 0;
}

/** Score, confidence and findings: change only with the scenario. */
const ResultSummary = memo(function ResultSummary({ result }: { result: DemoResult }) {
  const { risk, findings } = result;
  return (
    <div className="lp-demo__summary">
      <ScoreDial
        status={risk.status}
        score={risk.score ?? null}
        category={risk.category ?? null}
        source={risk.source}
        sourceLabel={DEMO_SCORE_CAPTION}
        size={156}
        title="Demonstration risk indicator"
      />
      <div className="lp-demo__summary-side">
        <ConfidenceMeter level={risk.confidenceLevel} value={risk.confidence} label="Tracking confidence" />
        <div>
          <h4 className="lp-demo__mini-title">Findings</h4>
          {findings.length === 0 ? (
            <p className="lp-demo__muted">No movement findings above the development thresholds.</p>
          ) : (
            <ul className="lp-demo__findings">
              {findings.map((f) => (
                <li key={f.id}>
                  {f.label}
                  {f.sides.map((s) => (
                    <span key={s} className={`lp-side lp-side--${s}`}>
                      {s === 'left' ? 'L' : 'R'}
                      <span className="mg-visually-hidden">{s === 'left' ? ' left side' : ' right side'}</span>
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
});

const Measurements = memo(function Measurements({ result }: { result: DemoResult }) {
  const isJump = result.scenario.type === 'jump_landing';
  const peakL = metric(result.features, 'knee_in_angle_peak', 'left')?.value ?? null;
  const peakR = metric(result.features, 'knee_in_angle_peak', 'right')?.value ?? null;
  return (
    <>
      <div className="lp-demo__block">
        <h4 className="lp-demo__mini-title">Knee alignment</h4>
        <div className="lp-demo__readouts">
          <AngleReadout value={peakL} label="Knee-in peak" side="left" note="median of reps" size="md" precision={1} />
          <AngleReadout value={peakR} label="Knee-in peak" side="right" note="median of reps" size="md" precision={1} />
        </div>
        <SymmetryBar
          kind="values"
          label="Left/right comparison of peak knee-in (median of repetitions)"
          left={peakL}
          right={peakR}
          formatValue={(v) => `${v.toFixed(1)}°`}
          showLabel
        />
      </div>
      <div className="lp-demo__block">
        <h4 className="lp-demo__mini-title">{isJump ? 'Landing analysis' : 'Set analysis'}</h4>
        <dl className="lp-demo__metrics">
          {result.measurements.map((m) => (
            <div key={m.id} className="lp-demo__metric">
              <dt>
                {m.label}
                <span className="lp-demo__metric-note">{m.note}</span>
              </dt>
              <dd className="mg-data">
                {m.value !== undefined ? (
                  m.value
                ) : (
                  <>
                    <span className="lp-side lp-side--left">L</span> {m.left}
                    <span className="lp-demo__sep" aria-hidden="true">
                      {' '}
                      ·{' '}
                    </span>
                    <span className="lp-side lp-side--right">R</span> {m.right}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
});

function LiveReadout({ result, frame }: { result: DemoResult; frame: number }) {
  const l = result.series.kneeInLeft[frame] ?? null;
  const r = result.series.kneeInRight[frame] ?? null;
  const t = ((result.replay.t[frame] ?? 0) / 1000).toFixed(2);
  return (
    <p className="lp-demo__live mg-data" aria-live="off">
      <span>Frame time {t} s</span>
      <span>
        <span className="lp-side lp-side--left">L</span> {l === null ? 'n/a' : fmtIn(l)}
      </span>
      <span>
        <span className="lp-side lp-side--right">R</span> {r === null ? 'n/a' : fmtIn(r)}
      </span>
    </p>
  );
}

export function Demo() {
  const root = useRef<HTMLElement>(null);
  const near = useNearViewport(root, '900px');
  const [scenarioId, setScenarioId] = useState<DemoScenarioId>(DEFAULT_SCENARIO);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState(0);
  const [lines, setLines] = useState(true);
  const [arcs, setArcs] = useState(true);
  const s = SECTIONS.demo;

  const load = useCallback((id: DemoScenarioId) => {
    try {
      const r = computeDemo(id);
      setResult(r);
      setFrame(initialFrameOf(r));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!near || result || failed) return;
    const id = window.setTimeout(() => load(scenarioId), 0);
    return () => window.clearTimeout(id);
  }, [near, result, failed, load, scenarioId]);

  // Precompute the other scenarios while the browser is idle so switching is instant.
  const ready = result !== null;
  useEffect(() => {
    if (!ready) return;
    const pending = DEMO_SCENARIOS.map((x) => x.id);
    let handle = 0;
    const schedule = (cb: () => void) =>
      typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 2000 }) : window.setTimeout(cb, 400);
    const cancel = (h: number) => (typeof window.cancelIdleCallback === 'function' ? window.cancelIdleCallback(h) : window.clearTimeout(h));
    const step = () => {
      const next = pending.shift();
      if (!next) return;
      try {
        computeDemo(next);
      } catch {
        /* computed again (and reported) on selection */
      }
      handle = schedule(step);
    };
    handle = schedule(step);
    return () => cancel(handle);
  }, [ready]);

  const select = (id: DemoScenarioId) => {
    setScenarioId(id);
    load(id);
  };

  const threshold = result ? flagThreshold(result) : 8;
  const annotate = useCallback(
    (i: number): PoseAnnotation[] | undefined => {
      if (!result) return undefined;
      const out: PoseAnnotation[] = [];
      const kL = result.series.kneeInLeft[i] ?? null;
      const kR = result.series.kneeInRight[i] ?? null;
      if (lines) {
        out.push({ kind: 'line', points: [23, 25, 27], tone: 'left' }, { kind: 'line', points: [24, 26, 28], tone: 'right' });
      }
      if (arcs) {
        // Arcs only where the knee is visibly inward, so a neutral stance stays uncluttered.
        if (kL !== null && kL >= ARC_MIN_DEG) out.push({ kind: 'angle', vertex: 25, from: 23, to: 27, label: `L ${fmtIn(kL)}`, tone: kL >= threshold ? 'highlight' : 'left' });
        if (kR !== null && kR >= ARC_MIN_DEG) out.push({ kind: 'angle', vertex: 26, from: 24, to: 28, label: `R ${fmtIn(kR)}`, tone: kR >= threshold ? 'highlight' : 'right' });
      }
      const flagged = [kL !== null && kL >= threshold ? 25 : -1, kR !== null && kR >= threshold ? 26 : -1].filter((v) => v >= 0);
      if (flagged.length > 0) out.push({ kind: 'highlight', landmarks: flagged });
      return out;
    },
    [result, lines, arcs, threshold],
  );


  return (
    <section id={s.id} className="lp-section lp-demo" aria-labelledby="demo-title" ref={root}>
      <div className="lp-container">
        <header className="lp-demo__head">
          <div>
            <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
            <h2 id="demo-title" className="lp-h2">
              {s.title}
            </h2>
          </div>
          <p className="lp-body-l lp-demo__intro">
            Choose a scenario to see what a result looks like. The skeleton, measurements and score are computed by the same analysis code the app
            uses, applied to simulated movement. Play, pause, scrub and step through the replay, or jump to a key moment.
          </p>
        </header>

        <p className="lp-demo__label" role="note">
          <InfoIcon size={20} />
          <span>
            <strong>{DEMO_DATA_LABEL}.</strong> Score source: {DEMO_SCORE_SOURCE}.
          </span>
        </p>

        <fieldset className="lp-demo__scenarios">
          <legend className="lp-demo__legend">Scenario</legend>
          {DEMO_SCENARIOS.map((sc, i) => (
            <label key={sc.id} className="lp-demo__scenario" data-checked={sc.id === scenarioId ? 'true' : 'false'}>
              <input type="radio" name="demo-scenario" value={sc.id} checked={sc.id === scenarioId} onChange={() => select(sc.id)} />
              <span className="lp-demo__scenario-index mg-data" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="lp-demo__scenario-name">{sc.label}</span>
              <span className="lp-demo__scenario-desc">{sc.description}</span>
            </label>
          ))}
        </fieldset>

        {failed ? (
          <p className="lp-demo__state" role="alert">
            The demonstration could not be prepared in this browser. Reload the page to try again.
          </p>
        ) : !result ? (
          <p className="lp-demo__state" role="status">
            Preparing the simulated session…
          </p>
        ) : (
          <div className="lp-demo__grid">
            <div className="lp-demo__replay">
              <div className="lp-demo__stage">
                <span className="lp-demo__tag">Simulated</span>
                <PoseReplay
                  key={result.scenario.id}
                  fps={result.replay.fps}
                  t={result.replay.t}
                  landmarks={result.display}
                  keyFrames={result.keyMoments}
                  video={result.replay.video}
                  annotate={annotate}
                  fit="cover"
                  label={`Skeleton replay: ${result.scenario.label} (simulated)`}
                  initialFrame={initialFrameOf(result)}
                  loop
                  onFrameChange={setFrame}
                />
              </div>
              <div className="lp-demo__toggles">
                <Switch size="sm" label="Hip–knee–ankle lines" checked={lines} onCheckedChange={setLines} />
                <Switch size="sm" label="Knee-in angle arcs" checked={arcs} onCheckedChange={setArcs} />
              </div>
              <LiveReadout result={result} frame={frame} />
            </div>
            <div className="lp-demo__panel" role="group" aria-labelledby="demo-result-title">
              <h3 id="demo-result-title" className="lp-demo__panel-title">
                Demonstration result
              </h3>
              <ResultSummary result={result} />
              <Measurements result={result} />
            </div>
            <div className="lp-demo__timeline-row">
              <Timeline replay={result.replay} series={result.series} frame={frame} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
