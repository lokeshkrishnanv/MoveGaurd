/**
 * Assign a routine from MoveGuard's exercise library to a shared athlete (verified clinician, cloud mode only).
 *
 * The clinician picks 1 to 8 exercises (in the order the athlete will do them) and may add a note. A confirmation
 * says that the routine replaces the athlete's current routine before anything is sent. Success is shown only once the
 * API returns the routine; while the server has no routine planner (503 `not_configured`) the form says so plainly and
 * nothing changes for the athlete.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Exercise, RoutinePlan } from '@moveguard/core';
import { Button, Checkbox, ChevronDownIcon, ChevronUpIcon, ConfirmDialog, ErrorState, IconButton, LiveRegion, TextField } from '@moveguard/ui';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { formatDateTime, plural } from '../dashboard/records';
import { CATEGORY_LABELS, dosageText } from '../exercises/labels';
import {
  ASSIGN_MAX_EXERCISES,
  ASSIGN_NOTE_MAX,
  assignProblemText,
  awaitingClinicalReview,
  estimatedMinutes,
  filterExercises,
  hasAssignErrors,
  moveExercise,
  toggleExercise,
  validateAssignment,
  type AssignErrors,
} from './assignRoutineModel';

type LibraryState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; exercises: Exercise[] };

export function AssignRoutineSection({ grantId }: { grantId: string }) {
  const repo = useRepository();
  const [library, setLibrary] = useState<LibraryState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    repo.listExercises().then(
      (exercises) => active && setLibrary({ kind: 'ready', exercises }),
      (err: unknown) => active && setLibrary({ kind: 'error', message: userMessage(err, 'The exercise library could not be loaded.') }),
    );
    return () => {
      active = false;
    };
  }, [repo, attempt]);

  // Device-only mode has no clinicians: nothing at all is rendered there.
  if (repo.mode !== 'cloud') return null;

  return (
    <section className="rec-section" aria-labelledby="clin-assign-title">
      <div className="rec-section__head">
        <div>
          <h2 id="clin-assign-title" className="mg-headline">
            Assign a routine
          </h2>
          <p className="mg-body-s mg-muted">
            Choose up to {ASSIGN_MAX_EXERCISES} exercises from the MoveGuard library. The routine replaces the athlete&rsquo;s current routine as soon as
            it is assigned, and the athlete sees that a clinician assigned it. A later assignment from you replaces this one.
          </p>
        </div>
      </div>
      {library.kind === 'loading' && (
        <p className="mg-body-s mg-muted" role="status">
          Loading the exercise library
        </p>
      )}
      {library.kind === 'error' && (
        <ErrorState
          headingLevel={3}
          title="The exercise library could not load"
          body={<p>{library.message}</p>}
          onRetry={() => {
            setLibrary({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {library.kind === 'ready' &&
        (library.exercises.length === 0 ? (
          <p className="mg-body-s mg-muted">The exercise library on the server is empty, so there is nothing to assign.</p>
        ) : (
          <AssignForm grantId={grantId} exercises={library.exercises} />
        ))}
    </section>
  );
}

function AssignForm({ grantId, exercises }: { grantId: string; exercises: Exercise[] }) {
  const repo = useRepository();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<AssignErrors>({});
  const [confirming, setConfirming] = useState(false);
  const [assigned, setAssigned] = useState<RoutinePlan | null>(null);
  const [announcement, setAnnouncement] = useState({ text: '', key: 0 });
  const [focusResult, setFocusResult] = useState(false);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const byId = useMemo(() => new Map(exercises.map((ex) => [ex.id, ex])), [exercises]);
  const shown = useMemo(() => filterExercises(exercises, query), [exercises, query]);
  const minutes = estimatedMinutes(selected);
  const full = selected.length >= ASSIGN_MAX_EXERCISES;
  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  useEffect(() => {
    if (!focusResult) return;
    resultRef.current?.focus();
    setFocusResult(false);
  }, [focusResult]);

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = validateAssignment(selected, note);
    setErrors(found);
    if (hasAssignErrors(found)) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[data-assign-invalid="true"] input, [aria-invalid="true"]')?.focus());
      return;
    }
    setConfirming(true);
  };

  const assign = async () => {
    try {
      const plan = await repo.assignRoutine(grantId, selected, note);
      setAssigned(plan);
      setConfirming(false);
      setSelected([]);
      setNote('');
      setQuery('');
      setFocusResult(true);
      setAnnouncement((a) => ({ text: "Routine assigned. It is now the athlete's current routine.", key: a.key + 1 }));
    } catch (err) {
      // Shown in the confirmation, which stays open; nothing is marked as assigned.
      throw new Error(assignProblemText(err));
    }
  };

  const noteLength = note.trim().length;

  return (
    <>
      {assigned && (
        <div className="rec-clin__done" role="group" aria-labelledby="clin-assign-done">
          <h3 id="clin-assign-done" ref={resultRef} tabIndex={-1} className="mg-title rec-clin__focus-target">
            Routine assigned
          </h3>
          <p className="mg-body-s">
            It is now the athlete&rsquo;s current routine: {plural(assigned.items.length, 'exercise')}, about{' '}
            {plural(Math.max(1, Math.round(assigned.totalSec / 60)), 'minute')}. Assigned {formatDateTime(assigned.createdAt)}.
          </p>
          <ol className="rec-clin__chosen">
            {assigned.items.map((item) => (
              <li key={item.exerciseId}>{nameOf(item.exerciseId)}</li>
            ))}
          </ol>
        </div>
      )}

      <form ref={formRef} className="rec-clin__form rec-clin__assign" onSubmit={review} noValidate aria-label="Assign a routine">
        {awaitingClinicalReview(exercises) && (
          <p className="mg-body-s mg-muted">These exercises have not yet been reviewed by a qualified physiotherapist.</p>
        )}
        <TextField label="Find an exercise" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" fieldClassName="rec-clin__search" />
        <fieldset
          className="app-fieldset"
          aria-describedby={errors.exerciseIds ? 'clin-assign-hint clin-assign-error' : 'clin-assign-hint'}
          data-assign-invalid={errors.exerciseIds ? 'true' : undefined}
        >
          <legend className="mg-label">Exercises</legend>
          <p id="clin-assign-hint" className="mg-body-s mg-muted app-fieldset__hint" aria-live="polite">
            {selected.length} of {ASSIGN_MAX_EXERCISES} chosen{full ? '. Untick one to choose another.' : '.'}
          </p>
          {errors.exerciseIds && (
            <p id="clin-assign-error" className="app-field-error">
              {errors.exerciseIds}
            </p>
          )}
          {shown.length === 0 ? (
            <p className="mg-body-s mg-muted">No exercises match &ldquo;{query.trim()}&rdquo;.</p>
          ) : (
            <ul className="rec-clin__exercises">
              {shown.map((ex) => (
                <li key={ex.id}>
                  <Checkbox
                    label={ex.name}
                    hint={[CATEGORY_LABELS[ex.category] ?? ex.category, ex.dosage ? dosageText(ex.dosage) : null].filter(Boolean).join('. ')}
                    checked={selected.includes(ex.id)}
                    disabled={full && !selected.includes(ex.id)}
                    onChange={(e) => {
                      setSelected((s) => toggleExercise(s, ex.id, e.target.checked));
                      if (errors.exerciseIds) setErrors((x) => ({ ...x, exerciseIds: undefined }));
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        {selected.length > 0 && (
          <div className="rec-clin__order">
            <h3 className="mg-label">In this order</h3>
            <ol className="rec-clin__chosen">
              {selected.map((id, index) => (
                <li key={id}>
                  <span>{nameOf(id)}</span>
                  <span className="rec-clin__order-tools">
                    <IconButton
                      size="sm"
                      variant="ghost"
                      label={`Move ${nameOf(id)} earlier`}
                      icon={<ChevronUpIcon size={16} />}
                      disabled={index === 0}
                      onClick={() => setSelected((s) => moveExercise(s, id, -1))}
                    />
                    <IconButton
                      size="sm"
                      variant="ghost"
                      label={`Move ${nameOf(id)} later`}
                      icon={<ChevronDownIcon size={16} />}
                      disabled={index === selected.length - 1}
                      onClick={() => setSelected((s) => moveExercise(s, id, 1))}
                    />
                  </span>
                </li>
              ))}
            </ol>
            <p className="mg-body-s mg-muted">{minutes ? `About ${plural(minutes, 'minute')} at the library dosage.` : 'The length is worked out when it is assigned.'}</p>
          </div>
        )}

        <label className="mg-label" htmlFor="clin-assign-note">
          Note for the athlete <span className="mg-muted">(optional)</span>
        </label>
        <textarea
          id="clin-assign-note"
          className="rec-clin__textarea"
          rows={3}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (errors.note) setErrors((x) => ({ ...x, note: undefined }));
          }}
          aria-describedby={errors.note ? 'clin-assign-note-hint clin-assign-note-error' : 'clin-assign-note-hint'}
          aria-invalid={errors.note ? true : undefined}
        />
        <p id="clin-assign-note-hint" className="mg-body-s mg-muted">
          The athlete sees it with the routine. Plain text, up to {ASSIGN_NOTE_MAX} characters ({noteLength} used).
        </p>
        {errors.note && (
          <p id="clin-assign-note-error" className="app-field-error">
            {errors.note}
          </p>
        )}
        <div className="rec-clin__actions">
          <Button type="submit">Review and assign</Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirming}
        title="Assign this routine?"
        description="It replaces the athlete's current routine straight away. The athlete sees that a clinician assigned it."
        confirmLabel="Assign routine"
        busyLabel="Assigning"
        onCancel={() => setConfirming(false)}
        onConfirm={assign}
      >
        <ol className="rec-clin__chosen">
          {selected.map((id) => (
            <li key={id}>{nameOf(id)}</li>
          ))}
        </ol>
        {minutes && <p className="mg-body-s">About {plural(minutes, 'minute')} at the library dosage.</p>}
        {note.trim() && (
          <p className="mg-body-s">
            <span className="mg-label">Note: </span>
            {note.trim()}
          </p>
        )}
      </ConfirmDialog>
      <LiveRegion message={announcement.text} announceKey={announcement.key} />
    </>
  );
}
