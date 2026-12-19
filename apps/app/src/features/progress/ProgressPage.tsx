import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { AdherenceSummary, AssessmentRecord, AssessmentSummary, AssessmentType, Baseline } from '@moveguard/core';
import {
  ArrowRightIcon,
  BaselineCompare,
  Button,
  ConfidenceMeter,
  EmptyState,
  ErrorState,
  RISK_SCORE_BANDS,
  RiskBadge,
  SegmentedControl,
  Select,
  TrendChart,
  riskSourceLabel,
} from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import type { Repository } from '../../services/data/types';
import { userMessage } from '../../services/data/userMessage';
import { currentStreak, formatDate, formatDateTime, isRetake, loadAllSummaries, plural, reassessmentText, typeLabel } from '../dashboard/records';
import { loadAdherence } from '../exercises/localAdherence';
import { AdherenceStrip } from './AdherenceStrip';
import {
  baselineFor,
  baselineView,
  compactMetricValue,
  filterHistory,
  measurementTrend,
  metricOptions,
  reminderRows,
  scoreTrend,
  trendRecordIds,
  typesWithRecords,
  unitAxisLabel,
  type TypeFilter,
} from './progressModel';
import '../dashboard/records.css';
import './progress.css';

const ADHERENCE_DAYS = 28;
const DEFAULT_INTERVAL_DAYS = 28;

interface ProgressData {
  summaries: AssessmentSummary[];
  baselines: Baseline[];
  adherence: AdherenceSummary | null;
  now: Date;
}

type LoadState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: ProgressData };

function useProgressData() {
  const repo = useRepository();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const summaries = await loadAllSummaries(repo);
        const [baselines, adherence] = await Promise.allSettled([repo.listBaselines(), loadAdherence(repo, ADHERENCE_DAYS)]);
        if (!active) return;
        setState({
          kind: 'ready',
          data: {
            summaries,
            baselines: baselines.status === 'fulfilled' ? baselines.value : [],
            adherence: adherence.status === 'fulfilled' ? adherence.value : null,
            now: new Date(),
          },
        });
      } catch (err) {
        if (active) setState({ kind: 'error', message: userMessage(err, 'Your records could not be loaded on this device.') });
      }
    })();
    return () => {
      active = false;
    };
  }, [repo, attempt]);
  const retry = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  const setBaselines = useCallback((baselines: Baseline[]) => {
    setState((s) => (s.kind === 'ready' ? { kind: 'ready', data: { ...s.data, baselines } } : s));
  }, []);
  return { state, retry, setBaselines, repo };
}

/** Full records (with measurements) for the given ids, cached across type switches. */
function useRecords(repo: Repository, ids: readonly string[]) {
  const cache = useRef(new Map<string, AssessmentRecord>());
  const [result, setResult] = useState<{ key: string; records: AssessmentRecord[]; failed: number } | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    let active = true;
    (async () => {
      let failed = 0;
      const idList = key ? key.split('|') : [];
      const loaded = await Promise.all(
        idList.map(async (id) => {
          const hit = cache.current.get(id);
          if (hit) return hit;
          try {
            const record = await repo.getAssessment(id);
            cache.current.set(id, record);
            return record;
          } catch {
            failed += 1;
            return null;
          }
        }),
      );
      if (active) setResult({ key, records: loaded.filter((r): r is AssessmentRecord => r !== null), failed });
    })();
    return () => {
      active = false;
    };
  }, [repo, key]);
  return result && result.key === key ? result : null;
}

export default function ProgressPage() {
  const auth = useAuth();
  const { state, retry, setBaselines, repo } = useProgressData();
  const intervalDays = auth.me?.profile?.reassessmentIntervalDays ?? DEFAULT_INTERVAL_DAYS;

  if (state.kind === 'loading') {
    return (
      <div className="rec-loading" role="status" aria-live="polite">
        <span className="mg-visually-hidden">Loading your progress</span>
        <span className="rec-loading__bar" />
        <span className="rec-loading__bar" />
      </div>
    );
  }

  const header = (
    <header className="rec-page__header">
      <p className="mg-eyebrow">Progress</p>
      <h1 className="mg-display-m">Your progress</h1>
      <p className="mg-body-l mg-muted">
        How your own assessments change over time. Charts appear only when there is real data. Retakes are listed but never used in trends.
      </p>
    </header>
  );

  if (state.kind === 'error') {
    return (
      <div className="rec-page">
        {header}
        <ErrorState title="Your progress could not load" body={<p>{state.message}</p>} onRetry={retry} />
      </div>
    );
  }

  const { data } = state;
  const types = typesWithRecords(data.summaries);

  return (
    <div className="rec-page rec-progress">
      {header}
      {types.length === 0 ? (
        <EmptyState
          eyebrow="Not enough data yet"
          headingLevel={2}
          title="Your trends start with your first assessment"
          body={<p>After two scored assessments of the same type you will see how your score and measurements change.</p>}
          action={
            <ButtonLink to="/assess" iconEnd={<ArrowRightIcon size={18} />}>
              Start an assessment
            </ButtonLink>
          }
        />
      ) : (
        <>
          <ScoreTrends summaries={data.summaries} baselines={data.baselines} types={types} />
          <TypeFocus summaries={data.summaries} baselines={data.baselines} types={types} repo={repo} onBaselines={setBaselines} />
        </>
      )}
      <AdherenceSection adherence={data.adherence} />
      {types.length > 0 && <Reminders summaries={data.summaries} intervalDays={intervalDays} now={data.now} />}
      {types.length > 0 && <History summaries={data.summaries} types={types} />}
    </div>
  );
}

// ───────────────────────────── score trends ─────────────────────────────

function ScoreTrends({ summaries, baselines, types }: { summaries: AssessmentSummary[]; baselines: Baseline[]; types: AssessmentType[] }) {
  return (
    <section className="rec-section" aria-labelledby="prog-scores-title">
      <div className="rec-section__head">
        <div>
          <h2 id="prog-scores-title" className="mg-headline">
            Movement risk score trends
          </h2>
          <p className="mg-body-s mg-muted">Scored assessments only, 0 to 100. Lower means fewer concerns were seen. Bands show the score categories.</p>
        </div>
      </div>
      <div className="rec-progress__charts">
        {types.map((type) => {
          const trend = scoreTrend(summaries, type);
          const label = typeLabel(type);
          const base = baselineFor(baselines, type);
          const baseScore = base ? summaries.find((s) => s.id === base.assessmentId)?.risk.score : undefined;
          const notes = [
            trend.retakeCount ? `${plural(trend.retakeCount, 'retake')} not shown` : null,
            trend.gapCount ? `${plural(trend.gapCount, 'assessment')} without a score shown as a gap` : null,
          ].filter(Boolean);
          return (
            <article key={type} className="rec-progress__chart">
              <h3 className="mg-title">{label}</h3>
              {trend.scoredCount >= 2 ? (
                <TrendChart
                  title={`${label} movement risk score`}
                  series={[{ id: `${type}-score`, label: 'Score', points: trend.points }]}
                  yDomain={[0, 100]}
                  yLabel="Score"
                  bands={RISK_SCORE_BANDS}
                  baseline={typeof baseScore === 'number' ? { value: Math.round(baseScore), label: 'Baseline' } : null}
                  formatValue={(v) => String(Math.round(v))}
                  height={200}
                />
              ) : (
                <p className="rec-progress__nodata mg-body-s">
                  <strong>Not enough data yet.</strong>{' '}
                  {trend.scoredCount === 1 ? 'One scored assessment so far.' : 'No scored assessment yet.'} A trend needs two scored {label.toLowerCase()}{' '}
                  assessments.
                </p>
              )}
              {notes.length > 0 && <p className="mg-body-s mg-muted">{notes.join('. ')}.</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ───────────────────────────── measurements and baseline (per type) ─────────────────────────────

interface TypeFocusProps {
  summaries: AssessmentSummary[];
  baselines: Baseline[];
  types: AssessmentType[];
  repo: Repository;
  onBaselines: (b: Baseline[]) => void;
}

function TypeFocus({ summaries, baselines, types, repo, onBaselines }: TypeFocusProps) {
  const [type, setType] = useState<AssessmentType>(() => summaries.find((s) => !isRetake(s))?.type ?? types[0]);
  const focusType = types.includes(type) ? type : types[0];
  const base = baselineFor(baselines, focusType);
  const ids = useMemo(() => {
    const list = trendRecordIds(summaries, focusType);
    if (base && !list.includes(base.assessmentId)) list.push(base.assessmentId);
    return list;
  }, [summaries, focusType, base]);
  const loaded = useRecords(repo, ids);
  const label = typeLabel(focusType);

  return (
    <section className="rec-section" aria-labelledby="prog-focus-title">
      <div className="rec-section__head">
        <div>
          <h2 id="prog-focus-title" className="mg-headline">
            Measurements and baseline
          </h2>
          <p className="mg-body-s mg-muted">Choose an assessment type to see one measurement over time and how your latest result compares with your baseline.</p>
        </div>
      </div>
      {types.length > 1 && (
        <div className="rec-progress__switch">
          <SegmentedControl
            aria-label="Assessment type"
            options={types.map((t) => ({ value: t, label: typeLabel(t) }))}
            value={focusType}
            onChange={(v) => setType(v as AssessmentType)}
          />
        </div>
      )}
      {!loaded ? (
        <p className="mg-body-s mg-muted" role="status">
          Loading {label.toLowerCase()} measurements
        </p>
      ) : (
        <div className="rec-progress__focus">
          <MeasurementTrend key={focusType} type={focusType} records={loaded.records} />
          <BaselineSection
            type={focusType}
            records={loaded.records}
            baseline={base}
            summaries={summaries}
            repo={repo}
            onBaselines={onBaselines}
          />
          {loaded.failed > 0 && <p className="mg-body-s mg-muted">{plural(loaded.failed, 'assessment')} could not be read and is left out.</p>}
        </div>
      )}
    </section>
  );
}

function MeasurementTrend({ type, records }: { type: AssessmentType; records: AssessmentRecord[] }) {
  const options = useMemo(() => metricOptions(type, records), [type, records]);
  const [metricId, setMetricId] = useState<string>(() => options[0]?.id ?? '');
  const option = options.find((o) => o.id === metricId) ?? options[0];
  const label = typeLabel(type);
  if (!option) {
    return (
      <div className="rec-progress__sub">
        <h3 className="mg-title">Measurement trend</h3>
        <p className="rec-progress__nodata mg-body-s">
          <strong>Not enough data yet.</strong> No {label.toLowerCase()} measurements have been recorded clearly enough to chart.
        </p>
      </div>
    );
  }
  const trend = measurementTrend(records, type, option);
  return (
    <div className="rec-progress__sub">
      <h3 className="mg-title">Measurement trend</h3>
      <Select
        label="Measurement"
        value={option.id}
        onChange={(e) => setMetricId(e.target.value)}
        options={options.map((o) => ({ value: o.id, label: o.sided ? `${o.label}, left and right` : o.label }))}
        fieldClassName="rec-progress__select"
      />
      {trend.measuredCount >= 2 ? (
        <TrendChart
          title={`${label}: ${option.label}`}
          series={trend.series}
          yLabel={unitAxisLabel(option.unit)}
          formatValue={(v) => compactMetricValue(v, option.unit)}
          height={220}
          showLegend={option.sided}
          description={option.unit === 'll' ? 'LL means leg lengths, measured from your own body in the video.' : undefined}
        />
      ) : (
        <p className="rec-progress__nodata mg-body-s">
          <strong>Not enough data yet.</strong> {option.label} was measured in {plural(trend.measuredCount, 'assessment')}. A trend needs two.
        </p>
      )}
    </div>
  );
}

interface BaselineSectionProps {
  type: AssessmentType;
  records: AssessmentRecord[];
  baseline: Baseline | null;
  summaries: AssessmentSummary[];
  repo: Repository;
  onBaselines: (b: Baseline[]) => void;
}

function BaselineSection({ type, records, baseline, summaries, repo, onBaselines }: BaselineSectionProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const label = typeLabel(type).toLowerCase();
  const latestScored = summaries.find((s) => s.type === type && s.status === 'completed' && s.risk.status === 'scored');
  const baseRecord = baseline ? (records.find((r) => r.id === baseline.assessmentId) ?? null) : null;
  const view = baseRecord ? baselineView(baseRecord, records) : null;

  const saveBaseline = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await repo.setBaseline(type, id);
      onBaselines(await repo.listBaselines());
      setMessage({ tone: 'ok', text: 'Baseline updated.' });
    } catch (err) {
      setMessage({ tone: 'error', text: userMessage(err, 'The baseline could not be saved. Please try again.') });
    } finally {
      setBusy(false);
    }
  };

  const canReplace = latestScored && (!baseline || baseline.assessmentId !== latestScored.id);

  return (
    <div className="rec-progress__sub">
      <h3 className="mg-title">Baseline comparison</h3>
      {!baseline ? (
        <p className="mg-body-s mg-muted">
          No baseline is set for {label}. A baseline is one of your own assessments that later ones are compared with. It is never a population norm.
        </p>
      ) : !baseRecord ? (
        <p className="mg-body-s mg-muted">Your {label} baseline from {formatDate(baseline.setAt)} could not be read.</p>
      ) : !view?.latest ? (
        <p className="mg-body-s mg-muted">
          Your baseline is the {label} assessment from {formatDate(baseRecord.createdAt)}. Take another {label} assessment to compare.
        </p>
      ) : (
        <>
          <p className="mg-body-s mg-muted">
            Latest scored {label} assessment ({formatDate(view.latest.createdAt)}) compared with your baseline ({formatDate(baseRecord.createdAt)}).
            {view.scoreDelta !== null &&
              ` Score ${view.scoreDelta === 0 ? 'unchanged' : view.scoreDelta < 0 ? `down ${plural(-view.scoreDelta, 'point')}` : `up ${plural(view.scoreDelta, 'point')}`}.`}{' '}
            Changes smaller than the measurement can reliably detect are shown as stable.
          </p>
          <BaselineCompare
            items={view.items}
            title={`${typeLabel(type)} baseline comparison`}
            baselineLabel={`Baseline (${formatDate(baseRecord.createdAt)})`}
            currentLabel={`Latest (${formatDate(view.latest.createdAt)})`}
            emptyMessage="No measurements could be compared. The two assessments may have used different camera views."
          />
        </>
      )}
      {canReplace && (
        <div className="rec-progress__actions">
          <Button variant="secondary" size="sm" loading={busy} loadingText="Saving" onClick={() => void saveBaseline(latestScored.id)}>
            {baseline ? 'Use latest as new baseline' : 'Use latest scored assessment as baseline'}
          </Button>
        </div>
      )}
      {message && (
        <p className={message.tone === 'error' ? 'app-field-error' : 'mg-body-s'} role={message.tone === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </div>
  );
}

// ───────────────────────────── adherence ─────────────────────────────

function AdherenceSection({ adherence }: { adherence: AdherenceSummary | null }) {
  const hasAny = adherence ? adherence.completedSessions + adherence.partialSessions > 0 : false;
  return (
    <section className="rec-section" aria-labelledby="prog-adherence-title">
      <div className="rec-section__head">
        <div>
          <h2 id="prog-adherence-title" className="mg-headline">
            Exercise completion
          </h2>
          <p className="mg-body-s mg-muted">Your routine sessions over the last {ADHERENCE_DAYS} days, with one session per day as the target.</p>
        </div>
        <Link className="rec-link mg-body-s" to="/routine">
          Your routine
        </Link>
      </div>
      {!adherence ? (
        <p className="mg-body-s mg-muted">Your routine history could not be loaded right now.</p>
      ) : !hasAny ? (
        <p className="rec-progress__nodata mg-body-s">
          <strong>Not enough data yet.</strong> No routine sessions were logged in the last {ADHERENCE_DAYS} days.
        </p>
      ) : (
        <>
          <dl className="rec-progress__stats">
            <div>
              <dt className="mg-body-s mg-muted">Completed days</dt>
              <dd className="mg-data-xl">{adherence.completedSessions}</dd>
            </div>
            <div>
              <dt className="mg-body-s mg-muted">Partly completed days</dt>
              <dd className="mg-data-xl">{adherence.partialSessions}</dd>
            </div>
            <div>
              <dt className="mg-body-s mg-muted">Adherence</dt>
              <dd className="mg-data-xl">{Math.round((adherence.completedSessions / Math.max(1, adherence.plannedSessions)) * 100)}%</dd>
            </div>
            <div>
              <dt className="mg-body-s mg-muted">Current streak (days)</dt>
              <dd className="mg-data-xl">{currentStreak(adherence)}</dd>
            </div>
          </dl>
          <AdherenceStrip byDay={adherence.byDay} caption={`Routine sessions per day, last ${ADHERENCE_DAYS} days`} />
        </>
      )}
    </section>
  );
}

// ───────────────────────────── reminders ─────────────────────────────

function Reminders({ summaries, intervalDays, now }: { summaries: AssessmentSummary[]; intervalDays: number; now: Date }) {
  const rows = reminderRows(summaries, intervalDays, now);
  return (
    <section className="rec-section" aria-labelledby="prog-reminders-title">
      <div className="rec-section__head">
        <div>
          <h2 id="prog-reminders-title" className="mg-headline">
            Reassessment reminders
          </h2>
          <p className="mg-body-s mg-muted">
            Due {plural(intervalDays, 'day')} after your latest scored assessment of each type. Reminders are shown here in the app only.{' '}
            <Link className="rec-link" to="/settings">
              Change interval
            </Link>
          </p>
        </div>
      </div>
      <div className="rec-table-scroll" role="region" aria-label="Reassessment due dates" tabIndex={0}>
        <table className="rec-table">
          <caption className="mg-visually-hidden">Reassessment due dates per assessment type</caption>
          <thead>
            <tr>
              <th scope="col">Assessment</th>
              <th scope="col">Latest scored</th>
              <th scope="col">Due</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.type}>
                <th scope="row">{row.label}</th>
                <td>{row.state.status === 'none' ? 'None yet' : formatDate(row.state.lastAt)}</td>
                <td>{row.state.status === 'none' ? 'Not set' : formatDate(row.state.dueDate)}</td>
                <td className={row.state.status === 'overdue' ? 'rec-progress__overdue' : undefined}>{reassessmentText(row.state)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ───────────────────────────── history ─────────────────────────────

function History({ summaries, types }: { summaries: AssessmentSummary[]; types: AssessmentType[] }) {
  const [filter, setFilter] = useState<TypeFilter>('all');
  const rows = filterHistory(summaries, filter);
  return (
    <section className="rec-section" aria-labelledby="prog-history-title">
      <div className="rec-section__head">
        <div>
          <h2 id="prog-history-title" className="mg-headline">
            Assessment history
          </h2>
          <p className="mg-body-s mg-muted">{plural(summaries.length, 'assessment')} recorded, newest first.</p>
        </div>
        <Select
          label="Show"
          value={filter}
          onChange={(e) => setFilter(e.target.value as TypeFilter)}
          options={[{ value: 'all', label: 'All types' }, ...types.map((t) => ({ value: t, label: typeLabel(t) }))]}
          fieldClassName="rec-progress__filter"
        />
      </div>
      <ul className="rec-progress__history">
        {rows.map((s) => (
          <li key={s.id}>
            <div className="rec-progress__history-main">
              <Link className="rec-progress__history-title" to={`/results/${encodeURIComponent(s.id)}`}>
                {typeLabel(s.type)}
              </Link>
              <time className="mg-body-s mg-muted" dateTime={s.createdAt}>
                {formatDateTime(s.createdAt)}
              </time>
            </div>
            <div className="rec-progress__history-result">
              <RiskBadge
                status={isRetake(s) ? 'retake_required' : s.risk.status}
                category={s.risk.category ?? null}
                score={s.risk.score ?? null}
              />
              {isRetake(s) ? (
                <span className="mg-body-s mg-muted">Not used in trends</span>
              ) : (
                <span className="mg-body-s mg-muted">{riskSourceLabel(s.risk.source)}</span>
              )}
            </div>
            <ConfidenceMeter level={s.risk.confidenceLevel} value={s.risk.confidence} size="compact" />
          </li>
        ))}
      </ul>
    </section>
  );
}
