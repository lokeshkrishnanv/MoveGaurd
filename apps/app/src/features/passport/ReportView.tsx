import { Link } from 'react-router';
import type { ActivityContext, ExperienceLevel, PassportReport, RiskCategory } from '@moveguard/core';
import { formatMetricValue, metricLabel } from '@moveguard/core';
import { Logo, RiskBadge, riskSourceLabel } from '@moveguard/ui';
import { formatDate, formatDateTime, plural, typeLabel } from '../dashboard/records';
import '../dashboard/records.css';
import './passport.css';

export const ACTIVITY_LABELS: Record<ActivityContext, string> = {
  running: 'Running',
  team_sport: 'Team sport',
  court_sport: 'Court sport',
  gym: 'Gym training',
  dance: 'Dance',
  general_fitness: 'General fitness',
  returning_to_activity: 'Returning to activity',
};

export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  new: 'New to training',
  regular: 'Trains regularly',
  competitive: 'Competitive',
};

const CATEGORY_LABELS: Record<RiskCategory, string> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated' };
const CONFIDENCE_LABELS = { high: 'High', medium: 'Medium', low: 'Low' } as const;

type ReportAssessment = PassportReport['assessments'][number];

function sideText(side?: 'left' | 'right'): string {
  return side === 'left' ? 'Left' : side === 'right' ? 'Right' : '';
}

function confidenceText(a: ReportAssessment): string {
  const pct = Number.isFinite(a.risk.confidence) ? `, ${Math.round(Math.min(1, Math.max(0, a.risk.confidence)) * 100)}%` : '';
  return `${CONFIDENCE_LABELS[a.risk.confidenceLevel] ?? 'Low'}${pct}`;
}

function signed(n: number): string {
  const r = Math.round(n);
  return r > 0 ? `+${r}` : String(r);
}

export interface ReportViewProps {
  report: PassportReport;
  /** 1 on the report page; 2 when the report sits inside another page */
  headingLevel?: 1 | 2;
  /** Hides the MoveGuard mark (e.g. inside the clinician page) */
  showMark?: boolean;
  /** Who reads it: the person it describes (default) or the clinician it was shared with. */
  audience?: 'owner' | 'clinician';
  /** When given, each assessment in the table links to its details (the clinician's drill-down). */
  assessmentHref?: (assessmentId: string) => string;
}

/**
 * The reviewer as the reader should see it. Reviews carry the athlete's view ("Your physiotherapist"); a clinician
 * reads the profession alone ("Physiotherapist").
 */
export function reviewerName(label: string, audience: 'owner' | 'clinician' = 'owner'): string {
  const text = label.trim() || 'Your clinician';
  if (audience === 'owner') return text;
  const role = text.replace(/^your\s+/i, '');
  return role.charAt(0).toUpperCase() + role.slice(1);
}

/** A professional, printable Movement Risk Passport. Only data present in the report is shown. */
export function ReportView({ report, headingLevel = 1, showMark = true, audience = 'owner', assessmentHref }: ReportViewProps) {
  const H = headingLevel === 1 ? 'h1' : 'h2';
  const S = headingLevel === 1 ? 'h2' : 'h3';
  const subject = report.subject;
  const hasSubject = Boolean(subject.displayName || subject.activityContexts?.length || subject.experienceLevel);
  const limitations = [...new Set(report.assessments.flatMap((a) => a.risk.limitations))];
  const dates = report.assessments.map((a) => a.createdAt).sort();

  return (
    <article className="rec-report" aria-labelledby="report-title">
      <header className="rec-report__header">
        {showMark && <Logo variant="lockup" size={28} className="rec-report__mark" />}
        <div className="rec-report__titles">
          <H id="report-title" className="mg-display-m rec-report__title">
            Movement Risk Passport
          </H>
          <p className="mg-body-s rec-report__meta">
            Generated {formatDateTime(report.generatedAt)}
            {dates.length > 0 &&
              ` · ${plural(report.assessments.length, 'assessment')}, ${formatDate(dates[0])}${dates.length > 1 ? ` to ${formatDate(dates[dates.length - 1])}` : ''}`}
          </p>
        </div>
        <p className="rec-report__notice">Screening summary. Not a diagnosis.</p>
      </header>

      <section className="rec-report__section" aria-labelledby="report-subject">
        <S id="report-subject" className="mg-title">
          Person
        </S>
        {hasSubject ? (
          <dl className="rec-report__facts">
            {subject.displayName && (
              <div>
                <dt>Name</dt>
                <dd>{subject.displayName}</dd>
              </div>
            )}
            {subject.activityContexts && subject.activityContexts.length > 0 && (
              <div>
                <dt>Activities</dt>
                <dd>{subject.activityContexts.map((a) => ACTIVITY_LABELS[a] ?? a).join(', ')}</dd>
              </div>
            )}
            {subject.experienceLevel && (
              <div>
                <dt>Experience</dt>
                <dd>{EXPERIENCE_LABELS[subject.experienceLevel] ?? subject.experienceLevel}</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="mg-body-s rec-report__muted">Identifying details were not included by the person who created this report.</p>
        )}
      </section>

      <section className="rec-report__section" aria-labelledby="report-assessments">
        <S id="report-assessments" className="mg-title">
          Assessments
        </S>
        {report.assessments.length === 0 ? (
          <p className="mg-body-s rec-report__muted">No assessments are included in this report.</p>
        ) : (
          <div className="rec-table-scroll" role="region" aria-label="Assessments table" tabIndex={0}>
            <table className="rec-table rec-report__table">
              <caption className="mg-visually-hidden">Assessments in this report, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Assessment</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="rec-num">
                    Score
                  </th>
                  <th scope="col">Confidence</th>
                  <th scope="col">Score source</th>
                </tr>
              </thead>
              <tbody>
                {report.assessments.map((a) => {
                  const scored = a.risk.status === 'scored' && typeof a.risk.score === 'number';
                  return (
                    <tr key={a.id}>
                      <td>{formatDate(a.createdAt)}</td>
                      <th scope="row">
                        {assessmentHref ? (
                          <Link className="rec-link" to={assessmentHref(a.id)}>
                            {typeLabel(a.type)}
                            <span className="mg-visually-hidden">, {formatDate(a.createdAt)}, open details</span>
                          </Link>
                        ) : (
                          typeLabel(a.type)
                        )}
                        <span className="rec-report__sub">{a.view === 'frontal' ? 'Front view' : 'Side view'}</span>
                      </th>
                      <td>
                        <RiskBadge
                          status={a.risk.status}
                          category={a.risk.category ?? null}
                          srPrefix="Category"
                        />
                      </td>
                      <td className="rec-num">{scored ? Math.round(a.risk.score as number) : 'None'}</td>
                      <td>{confidenceText(a)}</td>
                      <td>{riskSourceLabel(a.risk.source)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {report.progress.byType.length > 0 && (
        <section className="rec-report__section" aria-labelledby="report-progress">
          <S id="report-progress" className="mg-title">
            Progress comparison
          </S>
          <div className="rec-table-scroll" role="region" aria-label="Progress comparison table" tabIndex={0}>
            <table className="rec-table rec-report__table">
              <caption className="mg-visually-hidden">First and latest scored result per assessment type</caption>
              <thead>
                <tr>
                  <th scope="col">Assessment</th>
                  <th scope="col" className="rec-num">
                    Count
                  </th>
                  <th scope="col">First score</th>
                  <th scope="col">Latest score</th>
                  <th scope="col" className="rec-num">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.progress.byType.map((p) => (
                  <tr key={p.type}>
                    <th scope="row">{typeLabel(p.type)}</th>
                    <td className="rec-num">{p.count}</td>
                    <td>{typeof p.firstScore === 'number' ? `${Math.round(p.firstScore)} (${formatDate(p.firstAt ?? '')})` : 'Not scored'}</td>
                    <td>{typeof p.latestScore === 'number' ? `${Math.round(p.latestScore)} (${formatDate(p.latestAt ?? '')})` : 'Not scored'}</td>
                    <td className="rec-num">{typeof p.deltaScore === 'number' ? signed(p.deltaScore) : 'Not enough data'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mg-body-s rec-report__muted">Scores run from 0 to 100; a lower score means fewer movement concerns were seen.</p>
        </section>
      )}

      {report.assessments.length > 0 && (
        <section className="rec-report__section" aria-labelledby="report-details">
          <S id="report-details" className="mg-title">
            Measurements and movement observations
          </S>
          <div className="rec-report__details">
            {report.assessments.map((a) => (
              <AssessmentDetail key={a.id} a={a} headingLevel={headingLevel} />
            ))}
          </div>
        </section>
      )}

      <section className="rec-report__section" aria-labelledby="report-routines">
        <S id="report-routines" className="mg-title">
          Completed routines
        </S>
        <dl className="rec-report__facts">
          <div>
            <dt>Completed sessions</dt>
            <dd>{report.routines.completedSessions}</dd>
          </div>
          <div>
            <dt>Last completed</dt>
            <dd>{report.routines.lastCompletedAt ? formatDate(report.routines.lastCompletedAt) : 'None yet'}</dd>
          </div>
          <div>
            <dt>Adherence, last 28 days</dt>
            <dd>{typeof report.routines.adherence28d === 'number' ? `${Math.round(report.routines.adherence28d * 100)}%` : 'Not available'}</dd>
          </div>
        </dl>
      </section>

      <section className="rec-report__section" aria-labelledby="report-reviews">
        <S id="report-reviews" className="mg-title">
          Clinician reviews
        </S>
        {report.reviews.length === 0 ? (
          <p className="mg-body-s rec-report__muted">No clinician has reviewed these assessments.</p>
        ) : (
          <ul className="rec-report__reviews">
            {report.reviews.map((r) => (
              <li key={r.id}>
                <p className="mg-label">
                  {reviewerName(r.reviewerLabel, audience)}, {formatDate(r.createdAt)}
                </p>
                <p className="mg-body-s">
                  {r.decision === 'agree'
                    ? 'Agreed with the screening result.'
                    : `Changed the category to ${r.overrideCategory ? CATEGORY_LABELS[r.overrideCategory] : 'another category'}.`}{' '}
                  The original result is unchanged.
                </p>
                <p className="mg-body-s rec-report__quote">{r.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="rec-report__section rec-report__footer" aria-labelledby="report-limits">
        <S id="report-limits" className="mg-title">
          Important limitations
        </S>
        <p className="mg-body-s">
          <strong>{report.notice}</strong>
        </p>
        {limitations.length > 0 && (
          <ul className="mg-body-s rec-report__limits">
            {limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
      </footer>
    </article>
  );
}

function AssessmentDetail({ a, headingLevel }: { a: ReportAssessment; headingLevel: 1 | 2 }) {
  const T = headingLevel === 1 ? 'h3' : 'h4';
  const measurements = a.keyMeasurements.filter((m) => typeof m.value === 'number' && Number.isFinite(m.value));
  return (
    <div className="rec-report__assessment">
      <T className="mg-label rec-report__assessment-title">
        {typeLabel(a.type)}, {formatDate(a.createdAt)}
      </T>
      {a.explanationSummary && <p className="mg-body-s">{a.explanationSummary}</p>}
      {a.tags.length > 0 ? (
        <p className="mg-body-s">
          <span className="rec-report__muted">Observed: </span>
          {a.tags.map((t) => `${t.label}${t.side ? ` (${t.side})` : ''}`).join(', ')}
        </p>
      ) : (
        a.risk.status === 'scored' && <p className="mg-body-s rec-report__muted">No movement concerns were flagged.</p>
      )}
      {a.risk.status === 'retake_required' ? (
        <p className="mg-body-s rec-report__muted">Measurements are not reported for this recording because tracking was not reliable enough.</p>
      ) : measurements.length > 0 ? (
        <dl className="rec-report__measures">
          {measurements.map((m) => (
            <div key={`${m.id}-${m.side ?? 'both'}`}>
              <dt>
                {metricLabel(m.id)}
                {m.side && <span className="rec-report__sub">{sideText(m.side)}</span>}
              </dt>
              <dd>{formatMetricValue(m.value, m.unit)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mg-body-s rec-report__muted">No measurements were recorded clearly enough to report.</p>
      )}
    </div>
  );
}
