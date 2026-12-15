/** /exercises: the exercise library, filterable by target movement pattern and category. */
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getLibraryReviewStatus, type ErrorTagId, type Exercise, type ExerciseCategory } from '@moveguard/core';
import { Banner, Button, EmptyState, ErrorState, Select } from '@moveguard/ui';
import { RouteFallback } from '../../components/layout/RouteFallback';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { CATEGORY_LABELS, CATEGORY_ORDER, LEVEL_LABELS, LIBRARY_DRAFT_NOTICE, dosageText, tagLabel } from './labels';
import { useAsync } from './useAsync';
import './exercises.css';

const ALL = 'all';

export default function LibraryPage() {
  const repo = useRepository();
  const library = useAsync(() => repo.listExercises(), [repo]);
  const [params, setParams] = useSearchParams();
  const target = params.get('target') ?? ALL;
  const category = params.get('category') ?? ALL;

  const exercises = library.status === 'ready' ? library.data : [];
  const pending = exercises.some((e) => e.reviewStatus !== 'approved') || getLibraryReviewStatus() !== 'approved';

  const targetOptions = useMemo(() => {
    const ids = new Set<ErrorTagId>();
    exercises.forEach((e) => e.targets.forEach((t) => ids.add(t)));
    return [...ids].map((id) => ({ value: id, label: tagLabel(id) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [exercises]);

  const visible = exercises.filter(
    (e: Exercise) => (target === ALL || e.targets.includes(target as ErrorTagId)) && (category === ALL || e.category === (category as ExerciseCategory)),
  );
  const filtered = target !== ALL || category !== ALL;

  const setFilter = (key: 'target' | 'category', value: string) => {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  return (
    <div className="app-page ex-library">
      <header className="app-page__header">
        <p className="mg-eyebrow">Exercises</p>
        <h1 className="mg-display-m">Exercise library</h1>
        <p className="mg-body-l mg-muted">
          Every exercise MoveGuard can put in your routine, with a demonstration, step-by-step instructions and precautions.
        </p>
      </header>

      {library.status === 'loading' && <RouteFallback label="Loading exercises" />}

      {library.status === 'error' && (
        <ErrorState title="The exercise library did not load" body={userMessage(library.error)} onRetry={library.retry} headingLevel={2} />
      )}

      {library.status === 'ready' && (
        <>
          {pending && (
            <Banner tone="caution" title="Development draft">
              {LIBRARY_DRAFT_NOTICE}
            </Banner>
          )}

          <div className="ex-filters" role="group" aria-label="Filter exercises">
            <Select
              label="Movement pattern"
              value={target}
              onChange={(e) => setFilter('target', e.target.value)}
              options={[{ value: ALL, label: 'All movement patterns' }, ...targetOptions]}
            />
            <Select
              label="Category"
              value={category}
              onChange={(e) => setFilter('category', e.target.value)}
              options={[{ value: ALL, label: 'All categories' }, ...CATEGORY_ORDER.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))]}
            />
            {filtered && (
              <Button variant="ghost" size="sm" className="ex-filters__clear" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                Clear filters
              </Button>
            )}
          </div>

          <p className="mg-body-s mg-muted" role="status">
            Showing {visible.length} of {exercises.length} exercises
          </p>

          {visible.length === 0 ? (
            <EmptyState
              title="No exercises match these filters"
              body="Try another movement pattern or category."
              action={
                <Button variant="secondary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                  Clear filters
                </Button>
              }
              headingLevel={2}
            />
          ) : (
            <ul className="ex-list">
              {visible.map((e) => (
                <li key={e.id} className="ex-list__item">
                  <div className="ex-list__main">
                    <h2 className="mg-title">
                      <Link to={`/exercises/${e.id}`} className="ex-list__link">
                        {e.name}
                      </Link>
                    </h2>
                    <p className="mg-body-s mg-muted">{e.summary}</p>
                    <ul className="app-chiplist" aria-label="Movement patterns it targets">
                      {e.targets.map((t) => (
                        <li key={t}>{tagLabel(t)}</li>
                      ))}
                    </ul>
                  </div>
                  <dl className="ex-list__meta">
                    <div>
                      <dt>Category</dt>
                      <dd>{CATEGORY_LABELS[e.category]}</dd>
                    </div>
                    <div>
                      <dt>Dose</dt>
                      <dd>{dosageText(e.dosage)}</dd>
                    </div>
                    <div>
                      <dt>Level</dt>
                      <dd>{LEVEL_LABELS[e.level]}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
