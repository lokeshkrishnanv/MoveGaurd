import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import type { ClinicianNote, PassportReport } from '@moveguard/core';
import { Button, ChevronLeftIcon, ErrorState } from '@moveguard/ui';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { formatDateTime } from '../dashboard/records';
import { ReportView } from '../passport/ReportView';
import { AssignRoutineSection } from './AssignRoutineForm';
import { accessEnded, accessProblemText, sharedAssessmentPath } from './clinicianAssessmentModel';
import { MovementTrends } from './MovementTrends';
import '../dashboard/records.css';
import './clinician.css';

export const MAX_NOTE_CHARS = 2000;

type State = { kind: 'loading' } | { kind: 'error'; message: string; ended: boolean } | { kind: 'ready'; report: PassportReport; notes: ClinicianNote[] };

/**
 * A shared passport for a verified clinician: the report (read-only, each assessment opens in detail), movement
 * trends, routine assignment and private clinician notes.
 */
export default function ClinicianAthletePage() {
  const { grantId = '' } = useParams();
  const auth = useAuth();
  const repo = useRepository();
  const verified = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!verified || !grantId) return;
    let active = true;
    Promise.all([repo.getClinicianReport(grantId), repo.listClinicianNotes(grantId)])
      .then(([report, notes]) => active && setState({ kind: 'ready', report, notes }))
      .catch(
        (err: unknown) =>
          active && setState({ kind: 'error', message: accessProblemText(err, 'This shared passport could not be loaded.'), ended: accessEnded(err) }),
      );
    return () => {
      active = false;
    };
  }, [repo, grantId, verified, attempt]);

  return (
    <div className="rec-page">
      <Link className="rec-link rec-clin__back" to="/clinician">
        <ChevronLeftIcon size={18} />
        Shared athletes
      </Link>
      <header className="rec-page__header">
        <p className="mg-eyebrow">Shared passport</p>
        <h1 className="mg-display-m">Athlete passport</h1>
        <p className="mg-body-l mg-muted">
          The athlete&rsquo;s results are read-only. Open an assessment to see it in detail and review it. The athlete can revoke access at any time.
        </p>
      </header>
      {!verified ? (
        <p className="mg-body-l">Clinician access requires manual verification. No athlete data is shown.</p>
      ) : state.kind === 'loading' ? (
        <p className="mg-body-s mg-muted" role="status">
          Loading the shared passport
        </p>
      ) : state.kind === 'error' ? (
        <ErrorState
          title="The shared passport could not load"
          body={<p>{state.message}</p>}
          onRetry={
            state.ended
              ? undefined
              : () => {
                  setState({ kind: 'loading' });
                  setAttempt((n) => n + 1);
                }
          }
          secondaryAction={
            state.ended ? (
              <Link className="rec-link" to="/clinician">
                Shared athletes
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <ReportView
            report={state.report}
            headingLevel={2}
            showMark={false}
            audience="clinician"
            assessmentHref={(assessmentId) => sharedAssessmentPath(grantId, assessmentId)}
          />
          <MovementTrends report={state.report} />
          <AssignRoutineSection grantId={grantId} />
          <Notes
            grantId={grantId}
            notes={state.notes}
            onAdded={(note) => setState((s) => (s.kind === 'ready' ? { ...s, notes: [note, ...s.notes] } : s))}
          />
        </>
      )}
    </div>
  );
}

function Notes({ grantId, notes, onAdded }: { grantId: string; notes: ClinicianNote[]; onAdded: (n: ClinicianNote) => void }) {
  const repo = useRepository();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = text.trim();
  const tooLong = trimmed.length > MAX_NOTE_CHARS;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      setError('Write a note first.');
      return;
    }
    if (tooLong) {
      setError(`Notes can be up to ${MAX_NOTE_CHARS} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onAdded(await repo.addClinicianNote(grantId, trimmed));
      setText('');
    } catch (err) {
      setError(userMessage(err, 'The note could not be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rec-section" aria-labelledby="clin-notes-title">
      <h2 id="clin-notes-title" className="mg-headline">
        Your notes
      </h2>
      <form className="rec-clin__form" onSubmit={(e) => void submit(e)} noValidate>
        <label className="mg-label" htmlFor="clin-note">
          Add a note
        </label>
        <textarea
          id="clin-note"
          className="rec-clin__textarea"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="clin-note-hint"
          aria-invalid={error ? true : undefined}
        />
        <p id="clin-note-hint" className="mg-body-s mg-muted">
          Plain text, up to {MAX_NOTE_CHARS} characters ({trimmed.length} used).
        </p>
        {error && (
          <p className="app-field-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <Button type="submit" loading={busy} loadingText="Saving">
            Save note
          </Button>
        </div>
      </form>
      {notes.length === 0 ? (
        <p className="mg-body-s mg-muted">No notes yet.</p>
      ) : (
        <ul className="rec-clin__notes">
          {notes.map((n) => (
            <li key={n.id}>
              <p className="mg-label">{formatDateTime(n.createdAt)}</p>
              <p className="mg-body-s rec-clin__note-text">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
