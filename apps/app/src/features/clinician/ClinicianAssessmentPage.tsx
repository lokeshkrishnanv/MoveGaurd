/**
 * One shared assessment for its verified clinician (cloud mode): the result with score, confidence and what it rests
 * on, the movement patterns, the measurements, the baseline comparison when its baseline is shared too, the pain answer
 * and the movement replay when the athlete included them, the explanation the athlete was shown, and the clinician's
 * review. Read-only except for the review. Route: /clinician/athletes/:grantId/assessments/:assessmentId.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ClinicianAssessment, ReplayData } from '@moveguard/core';
import { BaselineCompare, ChevronLeftIcon, ConfidenceMeter, ErrorState, PoseCanvas, PoseReplay, ScoreDial } from '@moveguard/ui';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { ASSESSMENT_NAMES } from '../assessment/results/resultsModel';
import { makeReplayAnnotator, pickKeyFrameStills } from '../assessment/results/replayAnnotations';
import { formatDate, formatDateTime } from '../dashboard/records';
import {
  accessEnded,
  accessProblemText,
  assessmentTitle,
  baselineItems,
  isScoredAssessment,
  measurementGroups,
  painAnswer,
  patternItems,
  retakeReasons,
  trackingFacts,
  viewText,
} from './clinicianAssessmentModel';
import { ReviewSection } from './ReviewForm';
import '../dashboard/records.css';
import '../assessment/results/results.css';
import './clinician.css';

type Loaded = { kind: 'ready'; assessment: ClinicianAssessment } | { kind: 'error'; error: unknown };

export default function ClinicianAssessmentPage() {
  const { grantId = '', assessmentId = '' } = useParams();
  const auth = useAuth();
  const repo = useRepository();
  const verified = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; value: Loaded } | null>(null);
  const key = `${grantId}/${assessmentId}/${attempt}`;

  useEffect(() => {
    if (!verified || !grantId || !assessmentId) return;
    let active = true;
    repo.getClinicianAssessment(grantId, assessmentId).then(
      (assessment) => active && setLoaded({ key, value: { kind: 'ready', assessment } }),
      (error: unknown) => active && setLoaded({ key, value: { kind: 'error', error } }),
    );
    return () => {
      active = false;
    };
  }, [repo, grantId, assessmentId, verified, key]);

  // A result for another assessment (or an earlier attempt) is never shown while the new one loads.
  const state = loaded && loaded.key === key ? loaded.value : null;
  const assessment = state?.kind === 'ready' ? state.assessment : null;
  const athletePath = `/clinician/athletes/${encodeURIComponent(grantId)}`;

  return (
    <div className="rec-page">
      <Link className="rec-link rec-clin__back" to={athletePath}>
        <ChevronLeftIcon size={18} />
        Athlete passport
      </Link>
      <header className="rec-page__header">
        <p className="mg-eyebrow">Shared assessment</p>
        <h1 className="mg-display-m">{assessment ? assessmentTitle(assessment) : 'Shared assessment'}</h1>
        <p className="mg-body-l mg-muted">
          {assessment ? `${viewText(assessment.view)}. Recorded ${formatDateTime(assessment.createdAt)}. ` : ''}Read-only. The athlete can revoke
          access at any time.
        </p>
      </header>
      {!verified ? (
        <p className="mg-body-l">Clinician access requires manual verification. No athlete data is shown.</p>
      ) : !state ? (
        <p className="mg-body-s mg-muted" role="status">
          Loading the shared assessment
        </p>
      ) : state.kind === 'error' ? (
        <ErrorState
          title="The shared assessment could not load"
          body={<p>{accessProblemText(state.error, 'The shared assessment could not be loaded. Please try again.')}</p>}
          onRetry={accessEnded(state.error) ? undefined : () => setAttempt((n) => n + 1)}
          secondaryAction={
            <Link className="rec-link" to="/clinician">
              Shared athletes
            </Link>
          }
        />
      ) : (
        <AssessmentDetail grantId={grantId} assessment={state.assessment} />
      )}
    </div>
  );
}

function AssessmentDetail({ grantId, assessment }: { grantId: string; assessment: ClinicianAssessment }) {
  const { risk } = assessment;
  const scored = isScoredAssessment(assessment);
  const retake = retakeReasons(assessment);
  const facts = trackingFacts(assessment);
  const patterns = patternItems(assessment);
  const groups = measurementGroups(assessment);
  const pain = painAnswer(assessment);
  const baseline = baselineItems(assessment);

  return (
    <>
      <section className="rec-section" aria-labelledby="clin-a-result">
        <h2 id="clin-a-result" className="mg-headline">
          Result
        </h2>
        <div className="rec-clin__result">
          <div className="rec-clin__score">
            <ScoreDial
              status={risk.status}
              score={risk.score ?? null}
              category={risk.category ?? null}
              source={risk.source}
              modelVersion={risk.modelVersion ?? null}
              size={168}
              title="Movement screening score"
            />
            {retake.length > 0 && (
              <ul className="res-list mg-body-s">
                {retake.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="rec-clin__confidence">
            <h3 className="mg-title">Confidence</h3>
            <ConfidenceMeter level={risk.confidenceLevel} value={risk.confidence} label="Tracking confidence" />
            <ul className="res-list mg-body-s">
              {facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mg-body-s">
          The score runs from 0 to 100; higher numbers mean more of the movement patterns this screening looks for. It is not an injury probability
          and not a diagnosis.
        </p>
        {risk.limitations.length > 0 && (
          <ul className="res-list mg-body-s mg-muted">
            {risk.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        {scored && (
          <p className="mg-body-s">
            <a className="rec-link" href="#clin-review">
              Review this result
            </a>
          </p>
        )}
      </section>

      <section className="rec-section" aria-labelledby="clin-a-pain">
        <h2 id="clin-a-pain" className="mg-headline">
          Pain before the assessment
        </h2>
        <p className={pain.shared ? 'mg-body-l' : 'mg-body-s mg-muted'}>{pain.text}</p>
      </section>

      <section className="rec-section" aria-labelledby="clin-a-patterns">
        <h2 id="clin-a-patterns" className="mg-headline">
          Movement patterns
        </h2>
        {patterns.length === 0 ? (
          <p className="mg-body-s">
            {scored ? 'No movement patterns stood out above the screening thresholds.' : 'Patterns are not reported for a recording without a score.'}
          </p>
        ) : (
          <ul className="rec-clin__patterns">
            {patterns.map((p) => (
              <li key={p.key}>
                <h3 className="mg-title">{p.label}</h3>
                <p className="mg-body-s mg-muted">
                  {p.sideText}. {p.severity} pattern: how far past the screening threshold it was, not how serious it is.
                </p>
                {p.measurements.length > 0 && (
                  <dl className="rec-clin__facts">
                    {p.measurements.map((m) => (
                      <div key={m.label}>
                        <dt>{m.label}</dt>
                        <dd className="mg-data">{m.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rec-section" aria-labelledby="clin-a-replay">
        <h2 id="clin-a-replay" className="mg-headline">
          Movement replay
        </h2>
        {assessment.replay ? (
          <Replay assessment={assessment} replay={assessment.replay} />
        ) : (
          <p className="mg-body-s mg-muted">The athlete did not share the movement replay with this link.</p>
        )}
      </section>

      <section className="rec-section" aria-labelledby="clin-a-measures">
        <h2 id="clin-a-measures" className="mg-headline">
          Measurements
        </h2>
        {groups.length === 0 ? (
          <p className="mg-body-s">No measurements were recorded for this assessment.</p>
        ) : (
          <>
            <p className="mg-body-s mg-muted">Typical values across the valid repetitions. &ldquo;Stood out&rdquo; marks values past a screening threshold.</p>
            {groups.map((g) => (
              <div key={g.title} className="rec-table-scroll" role="region" aria-label={`${g.title} measurements`} tabIndex={0}>
                <table className="rec-table">
                  <caption className="rec-clin__caption mg-title">{g.title}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Measurement</th>
                      <th scope="col">Side</th>
                      <th scope="col">Value</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.key}>
                        <th scope="row">{r.label}</th>
                        <td>{r.side || 'Both'}</td>
                        <td className="mg-data">{r.value}</td>
                        <td>{[r.flagged ? 'Stood out' : null, r.note].filter(Boolean).join('. ') || 'None'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        )}
      </section>

      {assessment.baselineComparison && (
        <section className="rec-section" aria-labelledby="clin-a-baseline">
          <h2 id="clin-a-baseline" className="mg-headline">
            Compared with the athlete&rsquo;s baseline
          </h2>
          <p className="mg-body-s mg-muted">
            The athlete&rsquo;s baseline is from {formatDate(assessment.baselineComparison.baselineDate)} and is shared under this link too.
            {typeof assessment.baselineComparison.scoreDelta === 'number' &&
              ` Score change since then: ${signed(assessment.baselineComparison.scoreDelta)} (a lower score means fewer concerns).`}
          </p>
          <BaselineCompare
            items={baseline}
            title="Measurements compared with the baseline"
            baselineLabel={`Baseline (${formatDate(assessment.baselineComparison.baselineDate)})`}
            currentLabel="This assessment"
            emptyMessage="No measurement could be compared with the baseline."
          />
        </section>
      )}

      <section className="rec-section" aria-labelledby="clin-a-told">
        <h2 id="clin-a-told" className="mg-headline">
          What the athlete was told
        </h2>
        <p className="mg-body-s mg-muted">The explanation MoveGuard showed the athlete with this result, in its own words.</p>
        {assessment.explanation.summary && <blockquote className="rec-clin__quote">{assessment.explanation.summary}</blockquote>}
        {assessment.explanation.observations.length > 0 && (
          <ul className="res-list mg-body-s">
            {assessment.explanation.observations.map((o, i) => (
              <li key={`${o.tagId}-${o.side ?? 'both'}-${i}`}>{o.text}</li>
            ))}
          </ul>
        )}
        {assessment.explanation.disclaimer && <p className="mg-body-s mg-muted">{assessment.explanation.disclaimer}</p>}
      </section>

      <ReviewSection key={assessment.id} grantId={grantId} assessment={assessment} />
    </>
  );
}

function signed(n: number): string {
  const r = Math.round(n);
  return r > 0 ? `+${r}` : String(r);
}

/** The athlete's tracked skeleton (never video) with the key moments as stills. */
function Replay({ assessment, replay }: { assessment: ClinicianAssessment; replay: ReplayData }) {
  const tags = useMemo(() => (assessment.risk.status === 'scored' ? assessment.risk.tags : []), [assessment.risk]);
  const annotate = useMemo(() => makeReplayAnnotator(replay, assessment.type, assessment.view, tags), [replay, assessment.type, assessment.view, tags]);
  const stills = useMemo(() => pickKeyFrameStills(replay), [replay]);
  const name = ASSESSMENT_NAMES[assessment.type]?.toLowerCase() ?? 'assessment';
  if (!replay.landmarks.some((frame) => frame !== null)) {
    return <p className="mg-body-s">No body positions were recorded, so there is nothing to replay.</p>;
  }
  return (
    <>
      <p className="mg-body-s mg-muted">
        {assessment.view === 'frontal'
          ? "The athlete's tracked skeleton, never video. Dashed lines join hip, knee and ankle; the arcs show how far each knee moved inward."
          : "The athlete's tracked skeleton, never video. The arc shows the knee bend on the side nearer the camera; the dashed line shows trunk lean."}
      </p>
      <PoseReplay
        fps={replay.fps}
        t={replay.t}
        landmarks={replay.landmarks}
        keyFrames={replay.keyFrames}
        video={replay.video}
        annotate={annotate}
        label={`Skeleton replay of the athlete's ${name}`}
        className="res-replay"
      />
      {stills.length > 0 && (
        <div className="res-stills">
          <h3 className="mg-title">Important moments</h3>
          <ul className="res-stills__list">
            {stills.map((s) => (
              <li key={s.index}>
                <figure className="res-still">
                  <PoseCanvas
                    landmarks={replay.landmarks[s.index] ?? null}
                    video={replay.video}
                    annotations={annotate(s.index)}
                    label={`${s.label}, still frame`}
                    className="res-still__canvas"
                  />
                  <figcaption className="mg-body-s">
                    {s.label}
                    <span className="mg-data mg-muted res-still__time">{(s.t / 1000).toFixed(1)} s</span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
