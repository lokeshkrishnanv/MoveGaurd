/**
 * Core capabilities, deliberately varied: a lead feature with a live skeleton loop, an assessment strip built
 * from the real protocols, an editorial list with small diagrams, a measurement table built from the analysis
 * layout, and an "after the assessment" row.
 */
import { useRef, type ReactNode } from 'react';
import { getCue, getProtocol, metricLabel, METRIC_LAYOUT, type AssessmentType, type MetricId, type MetricUnit } from '@moveguard/core';
import { ProgressIcon, RoutineIcon, SpeakerIcon } from '@moveguard/ui';
import { CAPABILITIES, SECTIONS, type Capability } from './content';
import { RigLoop } from './capabilities/RigLoop';
import { AsymmetryDiagram, FatigueDiagram, KneeDiagram, LandingDiagram } from './capabilities/Diagrams';
import { useReveal } from '../lib/motion';

const cap = (id: string): Capability => CAPABILITIES.find((c) => c.id === id)!;

const ASSESSMENTS: readonly { type: AssessmentType; capability: string | null }[] = [
  { type: 'jump_landing', capability: 'jump' },
  { type: 'squat', capability: 'squat' },
  { type: 'single_leg_squat', capability: null },
  { type: 'running', capability: 'running' },
];

const UNIT_LABEL: Record<MetricUnit, string> = {
  deg: 'degrees',
  ratio: 'ratio',
  percent: 'percent',
  s: 'seconds',
  spm: 'steps per minute',
  ll: 'leg lengths',
  hw: 'hip widths',
  tl_per_s2: 'torso lengths per s²',
};

const TYPE_SHORT: Record<AssessmentType, string> = {
  jump_landing: 'Jump landing',
  squat: 'Squat',
  single_leg_squat: 'Single-leg squat',
  running: 'Running',
};

const TABLE_METRICS: readonly MetricId[] = [
  'knee_in_angle_peak',
  'knee_flexion_initial_contact',
  'knee_flexion_excursion',
  'time_to_stabilize',
  'squat_depth',
  'pelvic_drop_peak',
  'trunk_lateral_lean_peak',
  'cadence',
  'overstride',
  'knee_flexion_asymmetry',
  'form_drift_knee_in',
  'movement_consistency',
];

/** Rows of the measurement table, derived from the analysis metric layout (unit, per side, assessments). */
export function measurementRows() {
  return TABLE_METRICS.map((id) => {
    const types = (Object.keys(METRIC_LAYOUT) as AssessmentType[]).filter((t) => METRIC_LAYOUT[t].some(([m]) => m === id));
    const entry = types.length > 0 ? METRIC_LAYOUT[types[0]!].find(([m]) => m === id)! : null;
    return {
      id,
      label: metricLabel(id),
      unit: entry ? UNIT_LABEL[entry[1]] : '',
      perSide: entry ? entry[2] : false,
      types: types.map((t) => TYPE_SHORT[t]),
    };
  });
}

function EditorialItem({ capability, diagram }: { capability: Capability; diagram: ReactNode }) {
  return (
    <li className="lp-cap-list__item" id={`capability-${capability.id}`} data-reveal>
      <div className="lp-cap-list__diagram">{diagram}</div>
      <div>
        <h3 className="lp-cap-list__title">{capability.title}</h3>
        <p className="lp-cap-list__text">{capability.text}</p>
      </div>
    </li>
  );
}

export function Capabilities() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);
  const s = SECTIONS.features;
  const tracking = cap('tracking');
  const coachingCues = ['knees_aligned', 'softer_landing', 'hips_level']
    .map((id) => getCue(id)?.text)
    .filter((t): t is string => !!t);
  const rows = measurementRows();

  return (
    <section id={s.id} className="lp-section lp-caps" aria-labelledby="features-title" ref={root}>
      <div className="lp-container">
        <header className="lp-caps__head">
          <p className="mg-eyebrow lp-eyebrow">{s.eyebrow}</p>
          <h2 id="features-title" className="lp-h2">
            {s.title}
          </h2>
        </header>

        {/* Lead feature */}
        <article className="lp-caps__lead" id={`capability-${tracking.id}`} data-reveal>
          <div className="lp-caps__lead-visual">
            <RigLoop />
          </div>
          <div className="lp-caps__lead-copy">
            <p className="mg-eyebrow lp-caps__index">01 · Tracking</p>
            <h3 className="lp-h3">{tracking.title}</h3>
            <p className="lp-body-l">{tracking.text}</p>
            <dl className="lp-caps__facts">
              <div>
                <dt>Landmarks per frame</dt>
                <dd className="mg-data">33</dd>
              </div>
              <div>
                <dt>Where tracking runs</dt>
                <dd>In your browser</dd>
              </div>
              <div>
                <dt>What is kept</dt>
                <dd>Keypoints, never video</dd>
              </div>
            </dl>
          </div>
        </article>

        {/* Assessment strip */}
        <div className="lp-caps__strip-wrap">
          <h3 className="lp-caps__subhead mg-eyebrow">02 · Assessments</h3>
          <ul className="lp-caps__strip">
            {ASSESSMENTS.map(({ type, capability }, i) => {
              const p = getProtocol(type);
              const c = capability ? cap(capability) : null;
              return (
                <li key={type} className="lp-caps__assessment" id={c ? `capability-${c.id}` : undefined} data-reveal={i}>
                  <p className="lp-caps__assessment-meta mg-data">
                    {p.cameraSetup.view === 'frontal' ? 'Front view' : 'Side view'} · about {p.approxDurationMin} min
                  </p>
                  <h4 className="lp-caps__assessment-title">{c ? c.title : p.title}</h4>
                  <p className="lp-caps__assessment-text">{p.summary}</p>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Editorial list with diagrams */}
        <div className="lp-caps__editorial">
          <h3 className="lp-caps__subhead mg-eyebrow">03 · What the analysis looks at</h3>
          <ul className="lp-cap-list">
            <EditorialItem capability={cap('knee')} diagram={<KneeDiagram />} />
            <EditorialItem capability={cap('asymmetry')} diagram={<AsymmetryDiagram />} />
            <EditorialItem capability={cap('landing')} diagram={<LandingDiagram />} />
            <EditorialItem capability={cap('fatigue')} diagram={<FatigueDiagram />} />
          </ul>
        </div>

        {/* Measurement table */}
        <div className="lp-caps__table-wrap" data-reveal>
          <h3 className="lp-caps__subhead mg-eyebrow" id="measurements-title">
            04 · Measurements in a result
          </h3>
          <div className="lp-table-scroll" role="region" aria-labelledby="measurements-title" tabIndex={0}>
            <table className="lp-table">
              <thead>
                <tr>
                  <th scope="col">Measurement</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Per side</th>
                  <th scope="col">Assessments</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.label}</th>
                    <td className="mg-data">{r.unit}</td>
                    <td>{r.perSide ? 'L and R' : 'Both sides'}</td>
                    <td>{r.types.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lp-caps__table-note">
            Each measurement is shown only when tracking supports it. Missing values are marked as unavailable, never estimated.
          </p>
        </div>

        {/* After the assessment */}
        <div className="lp-caps__after">
          <h3 className="lp-caps__subhead mg-eyebrow">05 · After the assessment</h3>
          <ul className="lp-caps__after-list">
            <li id={`capability-${cap('exercises').id}`} data-reveal={0}>
              <RoutineIcon size={28} className="lp-caps__icon" />
              <h4 className="lp-caps__after-title">{cap('exercises').title}</h4>
              <p>{cap('exercises').text}</p>
            </li>
            <li id={`capability-${cap('coaching').id}`} data-reveal={1}>
              <SpeakerIcon size={28} className="lp-caps__icon" />
              <h4 className="lp-caps__after-title">{cap('coaching').title}</h4>
              <p>{cap('coaching').text}</p>
              {coachingCues.length > 0 && (
                <ul className="lp-caps__cues" aria-label="Examples of spoken cues">
                  {coachingCues.map((c) => (
                    <li key={c} className="mg-data">
                      “{c}”
                    </li>
                  ))}
                </ul>
              )}
            </li>
            <li id={`capability-${cap('progress').id}`} data-reveal={2}>
              <ProgressIcon size={28} className="lp-caps__icon" />
              <h4 className="lp-caps__after-title">{cap('progress').title}</h4>
              <p>{cap('progress').text}</p>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
