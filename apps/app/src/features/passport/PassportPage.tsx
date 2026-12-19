import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { AssessmentSummary, PassportReport } from '@moveguard/core';
import { ArrowRightIcon, Button, Checkbox, CopyButton, DownloadIcon, EmptyState, ErrorState, LockIcon, RadioGroup, RiskBadge } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { downloadBlob } from '../../services/data/download';
import { userMessage } from '../../services/data/userMessage';
import { formatDate, isRetake, loadAllSummaries, plural, typeLabel } from '../dashboard/records';
import {
  applyIncludeFlags,
  defaultReportRequest,
  isRequestReady,
  loadReportRequest,
  reportBlob,
  reportFileName,
  sanitizeReportRequest,
  saveReportRequest,
  type ReportRequest,
} from './passportOptions';
import { ACTIVITY_LABELS, EXPERIENCE_LABELS } from './ReportView';
import { reportSummaryText } from './reportSummary';
import { ShareSection } from './ShareSection';
import '../dashboard/records.css';
import './passport.css';

type ListState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; summaries: AssessmentSummary[] };
type PreviewState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; report: PassportReport };

/** Starts from the last options used in this tab (if still valid), otherwise the private default. */
function initialRequest(): ReportRequest {
  return loadReportRequest() ?? defaultReportRequest();
}

export default function PassportPage() {
  const repo = useRepository();
  const auth = useAuth();
  const navigate = useNavigate();
  const profile = auth.me?.profile ?? null;
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [request, setRequest] = useState<ReportRequest>(initialRequest);
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });

  useEffect(() => {
    let active = true;
    loadAllSummaries(repo)
      .then((summaries) => {
        if (!active) return;
        setList({ kind: 'ready', summaries });
        // Drop remembered ids that no longer exist on this device.
        const known = new Set(summaries.map((s) => s.id));
        setRequest((r) => (r.scope === 'selected' ? { ...r, assessmentIds: r.assessmentIds.filter((id) => known.has(id)) } : r));
      })
      .catch(
        (err) =>
          active &&
          setList({
            kind: 'error',
            message: userMessage(err, repo.mode === 'local' ? 'Your assessments could not be loaded on this device.' : 'Your assessments could not be loaded.'),
          }),
      );
    return () => {
      active = false;
    };
  }, [repo, attempt]);

  // Cloud mode only: sharing needs an account, so device-only mode shows nothing about it.
  const sharing = (summaries: AssessmentSummary[] | null) => (repo.mode === 'cloud' ? <ShareSection summaries={summaries} /> : null);

  const ready = isRequestReady(request);
  const requestKey = JSON.stringify(request);

  useEffect(() => {
    if (list.kind !== 'ready' || list.summaries.length === 0) return;
    if (!ready) {
      setPreview({ kind: 'idle' });
      return;
    }
    let active = true;
    setPreview({ kind: 'loading' });
    const req = sanitizeReportRequest(JSON.parse(requestKey)) ?? defaultReportRequest();
    repo
      .buildOwnReport(req)
      .then((report) => active && setPreview({ kind: 'ready', report: applyIncludeFlags(report, req.include) }))
      .catch((err) => active && setPreview({ kind: 'error', message: userMessage(err, 'The preview could not be built.') }));
    return () => {
      active = false;
    };
  }, [repo, list, ready, requestKey]);

  const openReport = useCallback(
    (print: boolean) => {
      saveReportRequest(request);
      navigate('/passport/report', { state: { reportRequest: request, print } });
    },
    [navigate, request],
  );

  const download = () => {
    if (preview.kind !== 'ready') return;
    downloadBlob(reportBlob(preview.report), reportFileName());
  };

  const header = (
    <header className="rec-page__header">
      <p className="mg-eyebrow">Risk Passport</p>
      <h1 className="mg-display-m">Your Movement Risk Passport</h1>
      <p className="mg-body-l mg-muted">
        A printable summary of your assessments that you can give to a physiotherapist, coach or doctor. It contains only what you choose
        below, and identifying details are left out unless you tick them.
      </p>
    </header>
  );

  if (list.kind === 'loading') {
    return (
      <div className="rec-page">
        {header}
        <div className="rec-loading" role="status">
          <span className="mg-visually-hidden">Loading your assessments</span>
          <span className="rec-loading__bar" />
          <span className="rec-loading__bar" />
        </div>
      </div>
    );
  }
  if (list.kind === 'error') {
    return (
      <div className="rec-page">
        {header}
        <ErrorState
          title="Your assessments could not load"
          body={<p>{list.message}</p>}
          onRetry={() => {
            setList({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
        {sharing(null)}
      </div>
    );
  }
  if (list.summaries.length === 0) {
    return (
      <div className="rec-page">
        {header}
        <EmptyState
          eyebrow="Nothing to include yet"
          headingLevel={2}
          title="Your passport is built from your assessments"
          body={<p>Record an assessment first. You can then view, print or download a passport with the results you choose.</p>}
          action={
            <ButtonLink to="/assess" iconEnd={<ArrowRightIcon size={18} />}>
              Start an assessment
            </ButtonLink>
          }
        />
        {sharing([])}
      </div>
    );
  }

  const summaries = list.summaries;

  return (
    <div className="rec-page rec-passport">
      {header}
      <div className="rec-passport__layout">
        <form className="rec-passport__options" onSubmit={(e) => e.preventDefault()} aria-labelledby="pp-options-title">
          <h2 id="pp-options-title" className="mg-headline">
            Choose what to include
          </h2>
          <RadioGroup
            label="Assessments"
            options={[
              { value: 'all', label: `All assessments (${summaries.length})`, description: 'Newest first, up to 100.' },
              { value: 'selected', label: 'Only the assessments I choose' },
            ]}
            value={request.scope}
            onChange={(scope) => setRequest((r) => ({ ...r, scope: scope as ReportRequest['scope'] }))}
          />
          {request.scope === 'selected' && (
            <AssessmentPicker
              summaries={summaries}
              selected={request.assessmentIds}
              onChange={(assessmentIds) => setRequest((r) => ({ ...r, assessmentIds }))}
            />
          )}
          <fieldset className="app-fieldset rec-passport__identity">
            <legend className="mg-label">Identifying details</legend>
            <p className="mg-body-s mg-muted app-fieldset__hint">Off by default. Tick only what you want the reader to see.</p>
            <Checkbox
              label="Name"
              hint={profile?.displayName ? `Shown as "${profile.displayName}"` : 'No name saved'}
              checked={request.include.displayName}
              disabled={!profile?.displayName}
              onChange={(e) => setRequest((r) => ({ ...r, include: { ...r.include, displayName: e.target.checked } }))}
            />
            <Checkbox
              label="Activities"
              hint={
                profile?.activityContexts.length
                  ? profile.activityContexts.map((a) => ACTIVITY_LABELS[a] ?? a).join(', ')
                  : 'None saved. You can add them in Settings.'
              }
              checked={request.include.activityContexts}
              disabled={!profile?.activityContexts.length}
              onChange={(e) => setRequest((r) => ({ ...r, include: { ...r.include, activityContexts: e.target.checked } }))}
            />
            <Checkbox
              label="Experience level"
              hint={profile ? EXPERIENCE_LABELS[profile.experienceLevel] : 'Not saved'}
              checked={request.include.experienceLevel}
              disabled={!profile}
              onChange={(e) => setRequest((r) => ({ ...r, include: { ...r.include, experienceLevel: e.target.checked } }))}
            />
          </fieldset>
        </form>

        <section className="rec-passport__preview" aria-labelledby="pp-preview-title">
          <h2 id="pp-preview-title" className="mg-headline">
            Preview
          </h2>
          <Preview state={preview} ready={ready} />
          <div className="rec-passport__actions">
            <Button onClick={() => openReport(false)} disabled={!ready} iconEnd={<ArrowRightIcon size={18} />}>
              View report
            </Button>
            <Button variant="secondary" onClick={() => openReport(true)} disabled={!ready}>
              Print or save as PDF
            </Button>
            <Button variant="ghost" onClick={download} disabled={preview.kind !== 'ready'} iconStart={<DownloadIcon size={18} />}>
              Download data (JSON)
            </Button>
            {preview.kind === 'ready' && (
              <CopyButton text={() => reportSummaryText(preview.report)} label="Copy report summary" variant="ghost" size="md" />
            )}
          </div>
          {!ready && (
            <p className="mg-body-s mg-muted" role="status">
              Choose at least one assessment to build a report.
            </p>
          )}
          <p className="rec-muted-note mg-body-s">
            <LockIcon size={18} />
            <span>
              {repo.mode === 'local'
                ? 'The report is put together on this device from your own records. Nothing is uploaded.'
                : 'The report is put together from your own records for you to view, print or download.'}
            </span>
          </p>
        </section>
      </div>
      {sharing(summaries)}
    </div>
  );
}

function AssessmentPicker({
  summaries,
  selected,
  onChange,
}: {
  summaries: AssessmentSummary[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const chosen = useMemo(() => new Set(selected), [selected]);
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onChange(summaries.filter((s) => next.has(s.id)).map((s) => s.id));
  };
  return (
    <fieldset className="app-fieldset rec-passport__picker">
      <legend className="mg-label">Assessments to include</legend>
      <div className="rec-passport__picker-tools">
        <span className="mg-body-s mg-muted" aria-live="polite">
          {plural(chosen.size, 'assessment')} selected
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(summaries.slice(0, 100).map((s) => s.id))}>
          Select all
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange([])} disabled={chosen.size === 0}>
          Clear
        </Button>
      </div>
      <ul className="rec-passport__picker-list">
        {summaries.map((s) => (
          <li key={s.id}>
            <Checkbox
              label={`${typeLabel(s.type)}, ${formatDate(s.createdAt)}`}
              hint={isRetake(s) ? 'Retake needed' : s.risk.status === 'scored' && typeof s.risk.score === 'number' ? `Score ${Math.round(s.risk.score)}` : 'Score unavailable'}
              checked={chosen.has(s.id)}
              onChange={(e) => toggle(s.id, e.target.checked)}
            />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function Preview({ state, ready }: { state: PreviewState; ready: boolean }) {
  if (!ready || state.kind === 'idle') {
    return <p className="mg-body-s mg-muted">The preview appears when at least one assessment is included.</p>;
  }
  if (state.kind === 'loading') {
    return (
      <p className="mg-body-s mg-muted" role="status">
        Building the preview
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p className="app-field-error" role="alert">
        {state.message}
      </p>
    );
  }
  const r = state.report;
  const s = r.subject;
  const identity = [
    s.displayName ? `name (${s.displayName})` : null,
    s.activityContexts?.length ? 'activities' : null,
    s.experienceLevel ? 'experience level' : null,
  ].filter(Boolean);
  const shown = r.assessments.slice(0, 6);
  return (
    <div className="rec-passport__summary" aria-live="polite">
      <dl className="rec-report__facts">
        <div>
          <dt>Assessments</dt>
          <dd>{plural(r.assessments.length, 'assessment')}</dd>
        </div>
        <div>
          <dt>Identifying details</dt>
          <dd>{identity.length ? `Included: ${identity.join(', ')}` : 'None. The report does not say who you are.'}</dd>
        </div>
        <div>
          <dt>Completed routines</dt>
          <dd>{plural(r.routines.completedSessions, 'session')}</dd>
        </div>
      </dl>
      <ul className="rec-passport__preview-list">
        {shown.map((a) => (
          <li key={a.id}>
            <span>
              <span className="mg-title">{typeLabel(a.type)}</span>
              <span className="mg-body-s mg-muted"> {formatDate(a.createdAt)}</span>
            </span>
            <RiskBadge status={a.risk.status} category={a.risk.category ?? null} score={a.risk.score ?? null} />
          </li>
        ))}
      </ul>
      {r.assessments.length > shown.length && (
        <p className="mg-body-s mg-muted">And {plural(r.assessments.length - shown.length, 'more assessment')} in the full report.</p>
      )}
      <p className="mg-body-s mg-muted">{r.notice}</p>
    </div>
  );
}
