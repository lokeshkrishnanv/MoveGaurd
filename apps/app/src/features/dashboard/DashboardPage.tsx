import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { listProtocols, type AdherenceSummary, type AssessmentSummary, type RoutineLog, type RoutinePlan } from '@moveguard/core';
import {
  AlertIcon,
  ArrowRightIcon,
  Banner,
  ConfidenceMeter,
  EmptyState,
  ErrorState,
  LockIcon,
  RiskBadge,
  ScoreDial,
  Sparkline,
} from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { AdherenceStrip } from '../progress/AdherenceStrip';
import { buildDashboardModel, changeText, type DashboardModel } from './dashboardModel';
import {
  countUnfinishedSessions,
  formatDate,
  formatDateTime,
  loadAllSummaries,
  plural,
  reassessmentText,
  relativeDay,
  typeLabel,
  type ReassessmentState,
} from './records';
import './records.css';
import './dashboard.css';

const DEFAULT_INTERVAL_DAYS = 28;
const ADHERENCE_DAYS = 28;

interface DashboardData {
  summaries: AssessmentSummary[];
  routine: RoutinePlan | null;
  adherence: AdherenceSummary | null;
  adherenceByDay: AdherenceSummary['byDay'];
  logs: RoutineLog[];
  unfinished: number;
  now: Date;
}

type LoadState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: DashboardData };

function settled<T>(r: PromiseSettledResult<T>, fallback: T): T {
  return r.status === 'fulfilled' ? r.value : fallback;
}

function useDashboardData() {
  const repo = useRepository();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const summaries = await loadAllSummaries(repo);
        const [routine, adherence, logs, unfinished] = await Promise.allSettled([
          repo.getCurrentRoutine(),
          repo.getAdherence(ADHERENCE_DAYS),
          repo.listRoutineLogs({ days: 60 }),
          countUnfinishedSessions(),
        ]);
        const adh = settled(adherence, null);
        if (active) {
          setState({
            kind: 'ready',
            data: {
              summaries,
              routine: settled(routine, null),
              adherence: adh,
              adherenceByDay: adh?.byDay ?? [],
              logs: settled(logs, []),
              unfinished: settled(unfinished, 0),
              now: new Date(),
            },
          });
        }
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
  return { state, retry, mode: repo.mode };
}

export default function DashboardPage() {
  const auth = useAuth();
  const { state, retry, mode } = useDashboardData();
  const profile = auth.me?.profile ?? null;

  if (state.kind === 'loading') {
    return (
      <div className="rec-loading" role="status" aria-live="polite">
        <span className="mg-visually-hidden">Loading your dashboard</span>
        <span className="rec-loading__bar" />
        <span className="rec-loading__bar" />
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="rec-page">
        <h1 className="mg-display-m">Dashboard</h1>
        <ErrorState title="Your dashboard could not load" body={<p>{state.message}</p>} onRetry={retry} />
      </div>
    );
  }

  const { data } = state;
  const intervalDays = profile?.reassessmentIntervalDays ?? DEFAULT_INTERVAL_DAYS;
  const model = buildDashboardModel({
    displayName: profile?.displayName,
    summaries: data.summaries,
    routine: data.routine,
    adherence: data.adherence,
    logs: data.logs,
    intervalDays,
    unfinishedCount: data.unfinished,
    now: data.now,
  });

  return (
    <div className="rec-page rec-dash">
      {model.showRecovery && (
        <Banner
          tone="info"
          title={model.unfinishedCount === 1 ? 'You have an unfinished assessment' : `You have ${model.unfinishedCount} unfinished assessments`}
          action={
            <ButtonLink to="/assess/recover" size="sm" variant="secondary">
              Review unfinished
            </ButtonLink>
          }
        >
          It was saved on this device. You can continue it or discard it.
        </Banner>
      )}

      {model.isEmpty ? <EmptyDashboard model={model} /> : <DashboardOverview model={model} data={data} intervalDays={intervalDays} />}

      {mode === 'local' && (
        <p className="rec-muted-note mg-body-s">
          <LockIcon size={18} aria-hidden="true" />
          <span>
            Device-only mode: your assessments, routines and profile are stored in this browser on this device and are not uploaded.
            You can download or delete them in{' '}
            <Link className="rec-link" to="/settings">
              Settings
            </Link>
            .
          </span>
        </p>
      )}
    </div>
  );
}

function EmptyDashboard({ model }: { model: DashboardModel }) {
  const protocols = listProtocols();
  return (
    <>
      <header className="rec-page__header">
        <p className="mg-eyebrow">Dashboard</p>
        <h1 className="mg-display-m">{model.greeting}</h1>
        <p className="mg-body-l mg-muted">
          Your dashboard fills in from your own assessments. Nothing is shown until you have recorded one.
        </p>
      </header>
      <section className="rec-dash__empty" aria-labelledby="dash-first-title">
        <EmptyState
          eyebrow="First step"
          headingLevel={2}
          title={<span id="dash-first-title">Start with a short movement assessment</span>}
          body={
            <>
              <p>
                You record a few repetitions of one movement in front of your camera. MoveGuard tracks body landmarks on this device,
                measures your movement pattern and suggests a short exercise routine. It is a movement screen, not a diagnosis.
              </p>
              <p>You need a camera, some clear floor space and a few minutes.</p>
            </>
          }
          action={
            <ButtonLink to="/assess" size="lg" iconEnd={<ArrowRightIcon size={18} />}>
              Start your first assessment
            </ButtonLink>
          }
        />
        <div className="rec-dash__protocols">
          <h3 className="mg-label">Assessments you can choose</h3>
          <ul>
            {protocols.map((p) => (
              <li key={p.type}>
                <span className="mg-title">{p.shortTitle}</span>
                <span className="mg-body-s mg-muted">
                  About {plural(p.approxDurationMin, 'minute')}, {p.cameraSetup.view === 'frontal' ? 'camera in front' : 'camera to the side'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

function leadText(model: DashboardModel, now: Date): string {
  const parts: string[] = [];
  if (model.last) parts.push(`Your last assessment was ${relativeDay(model.last.createdAt, now)}.`);
  const r = model.reassessment;
  if (r.status === 'upcoming') parts.push(`Your next reassessment is due ${r.days === 1 ? 'tomorrow' : `in ${r.days} days`}.`);
  else if (r.status === 'due_today') parts.push('A reassessment is due today.');
  else if (r.status === 'overdue') parts.push(`Your reassessment is ${r.days === 1 ? '1 day' : `${r.days} days`} overdue.`);
  return parts.join(' ');
}

function DashboardOverview({ model, data, intervalDays }: { model: DashboardModel; data: DashboardData; intervalDays: number }) {
  return (
    <>
      <header className="rec-dash__hero">
        <div className="rec-dash__intro">
          <p className="mg-eyebrow">Dashboard</p>
          <h1 className="mg-display-m">{model.greeting}</h1>
          <p className="mg-body-l mg-muted">{leadText(model, data.now)}</p>
          <div className="rec-dash__actions">
            <ButtonLink to="/assess" size="lg" iconEnd={<ArrowRightIcon size={18} />}>
              Start new assessment
            </ButtonLink>
            <ButtonLink to="/progress" size="lg" variant="secondary">
              View progress
            </ButtonLink>
          </div>
        </div>
        <LatestPanel model={model} />
      </header>

      <div className="rec-dash__grid">
        <div className="rec-dash__col">
          <ProgressOverview model={model} />
          <RecentActivity model={model} />
        </div>
        <div className="rec-dash__col">
          <RoutineSection model={model} />
          <ReassessmentSection state={model.reassessment} intervalDays={intervalDays} />
          <AdherenceSection model={model} byDay={data.adherenceByDay} />
        </div>
      </div>
    </>
  );
}

function LatestPanel({ model }: { model: DashboardModel }) {
  const scored = model.latestScored;
  const last = model.last;
  return (
    <section className="rec-dash__latest" aria-labelledby="dash-latest-title">
      <h2 id="dash-latest-title" className="mg-eyebrow">
        Latest movement score
      </h2>
      {scored ? (
        <div className="rec-dash__score">
          <ScoreDial
            score={scored.risk.score}
            category={scored.risk.category}
            source={scored.risk.source}
            size={176}
            title={`${typeLabel(scored.type)} movement score`}
          />
          <div className="rec-dash__score-facts">
            <p className="mg-title">{typeLabel(scored.type)}</p>
            <p className="mg-body-s mg-muted">{formatDateTime(scored.createdAt)}</p>
            <ConfidenceMeter level={scored.risk.confidenceLevel} value={scored.risk.confidence} size="compact" />
            <Link className="rec-link mg-body-s" to={`/results/${encodeURIComponent(scored.id)}`}>
              View this result
            </Link>
          </div>
        </div>
      ) : (
        <p className="mg-body-s mg-muted">No scored assessment yet. A score appears once an assessment is recorded clearly enough to measure.</p>
      )}
      {last && model.lastIsRetake && (
        <div className="rec-dash__retake">
          <p className="mg-label">Last assessment</p>
          <div className="rec-dash__retake-row">
            <RiskBadge status="retake_required" />
            <span className="mg-body-s">
              {typeLabel(last.type)}, {formatDate(last.createdAt)}. The recording was not clear enough to score.
            </span>
          </div>
          <Link className="rec-link mg-body-s" to={`/results/${encodeURIComponent(last.id)}`}>
            See what to change
          </Link>
        </div>
      )}
    </section>
  );
}

function ProgressOverview({ model }: { model: DashboardModel }) {
  return (
    <section className="rec-section" aria-labelledby="dash-progress-title">
      <div className="rec-section__head">
        <h2 id="dash-progress-title" className="mg-headline">
          Progress overview
        </h2>
        <Link className="rec-link mg-body-s" to="/progress">
          All progress
        </Link>
      </div>
      <p className="mg-body-s mg-muted">Movement risk score per assessment type, 0 to 100. Lower means fewer concerns were seen.</p>
      <ul className="rec-dash__trends">
        {model.progress.map((p) => {
          const change = changeText(p.change, p.firstAt);
          return (
            <li key={p.type} className="rec-dash__trend">
              <div className="rec-dash__trend-name">
                <span className="mg-title">{p.label}</span>
                <span className="mg-body-s mg-muted">{plural(p.count, 'assessment')}</span>
              </div>
              {p.explanation ? (
                <p className="mg-body-s mg-muted rec-dash__trend-note">{p.explanation}</p>
              ) : (
                <div className="rec-dash__trend-data">
                  <Sparkline
                    values={p.values}
                    label={`${p.label} risk score, last ${plural(p.values.length, 'scored assessment')}`}
                    domain={[0, 100]}
                    width={140}
                    height={36}
                  />
                  <span className="rec-dash__trend-latest">
                    <span className="mg-data">{p.latest}</span>
                    <span className="mg-body-s mg-muted">{change}</span>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecentActivity({ model }: { model: DashboardModel }) {
  return (
    <section className="rec-section" aria-labelledby="dash-activity-title">
      <h2 id="dash-activity-title" className="mg-headline">
        Recent activity
      </h2>
      <ol className="rec-dash__activity">
        {model.activity.map((item) => (
          <li key={item.id}>
            <span className="mg-eyebrow rec-dash__activity-kind">{item.kind === 'assessment' ? 'Assessment' : 'Routine'}</span>
            <span className="rec-dash__activity-body">
              {item.href ? (
                <Link className="rec-dash__activity-title" to={item.href}>
                  {item.title}
                </Link>
              ) : (
                <span className="rec-dash__activity-title">{item.title}</span>
              )}
              <span className="mg-body-s mg-muted">{item.detail}</span>
            </span>
            <time className="mg-body-s mg-muted rec-dash__activity-time" dateTime={item.at}>
              {formatDate(item.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RoutineSection({ model }: { model: DashboardModel }) {
  const r = model.routine;
  return (
    <section className="rec-section rec-dash__side" aria-labelledby="dash-routine-title">
      <h2 id="dash-routine-title" className="mg-title">
        Recommended routine
      </h2>
      {r.kind === 'plan' ? (
        <>
          <p className="rec-dash__big">
            <span className="mg-data-xl">{r.minutes}</span>
            <span className="mg-body-s mg-muted">min, {plural(r.itemCount, 'exercise')}</span>
          </p>
          <p className="mg-body-s mg-muted">{r.sourceLabel}</p>
          {r.note && <p className="mg-body-s">{r.note}</p>}
          <div className="rec-dash__actions">
            <ButtonLink to="/routine/play">Start routine</ButtonLink>
            <Link className="rec-link mg-body-s" to="/routine">
              View routine
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="mg-body-s mg-muted">{r.reason}</p>
          <Link className="rec-link mg-body-s" to="/exercises">
            Browse exercises
          </Link>
        </>
      )}
    </section>
  );
}

function ReassessmentSection({ state, intervalDays }: { state: ReassessmentState; intervalDays: number }) {
  return (
    <section className="rec-section rec-dash__side" aria-labelledby="dash-reassess-title">
      <h2 id="dash-reassess-title" className="mg-title">
        Upcoming reassessment
      </h2>
      <p className={state.status === 'overdue' ? 'rec-dash__due rec-dash__due--overdue' : 'rec-dash__due'}>
        {state.status === 'overdue' && <AlertIcon size={18} aria-hidden="true" />}
        <span className="mg-body-l">{reassessmentText(state)}</span>
      </p>
      {state.status !== 'none' && <p className="mg-body-s mg-muted">Due date: {formatDate(state.dueDate)}</p>}
      <p className="mg-body-s mg-muted">
        Every {plural(intervalDays, 'day')} after your latest scored assessment. Reminders appear here in the app.{' '}
        <Link className="rec-link" to="/settings">
          Change interval
        </Link>
      </p>
    </section>
  );
}

function AdherenceSection({ model, byDay }: { model: DashboardModel; byDay: AdherenceSummary['byDay'] }) {
  const a = model.adherence;
  return (
    <section className="rec-section rec-dash__side" aria-labelledby="dash-adherence-title">
      <h2 id="dash-adherence-title" className="mg-title">
        Exercise adherence
      </h2>
      {!a ? (
        <p className="mg-body-s mg-muted">Your routine history could not be loaded right now.</p>
      ) : !a.hasAny ? (
        <p className="mg-body-s mg-muted">No routine sessions logged in the last {a.days} days. Completed and partly completed sessions appear here.</p>
      ) : (
        <>
          <dl className="rec-dash__stats">
            <div>
              <dt className="mg-body-s mg-muted">Completed</dt>
              <dd className="mg-data">{plural(a.completed, 'day')}</dd>
            </div>
            <div>
              <dt className="mg-body-s mg-muted">Partly done</dt>
              <dd className="mg-data">{plural(a.partial, 'day')}</dd>
            </div>
            <div>
              <dt className="mg-body-s mg-muted">Current streak</dt>
              <dd className="mg-data">{plural(a.streak, 'day')}</dd>
            </div>
          </dl>
          <AdherenceStrip byDay={byDay} caption={`Routine sessions, last ${a.days} days`} compact />
          <p className="mg-body-s mg-muted">Last {a.days} days, one session per day as the target.</p>
        </>
      )}
    </section>
  );
}
