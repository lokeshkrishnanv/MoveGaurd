/** /exercises/:exerciseId: demonstration, instructions, dosage, rest, precautions and equipment. */
import { Link, useParams } from 'react-router';
import { AlertIcon, ChevronLeftIcon, ErrorState, InfoIcon } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { RouteFallback } from '../../components/layout/RouteFallback';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { ExerciseDemo } from './ExerciseDemo';
import { CATEGORY_LABELS, LEVEL_LABELS, dosageText, restText, tagLabel } from './labels';
import { useAsync } from './useAsync';
import './exercises.css';

export default function ExerciseDetailPage() {
  const { exerciseId = '' } = useParams();
  const repo = useRepository();
  const library = useAsync(() => repo.listExercises(), [repo]);

  if (library.status === 'loading') return <RouteFallback label="Loading the exercise" />;
  if (library.status === 'error') {
    return (
      <div className="app-page">
        <h1 className="mg-display-m">Exercise</h1>
        <ErrorState title="This exercise did not load" body={userMessage(library.error)} onRetry={library.retry} headingLevel={2} />
      </div>
    );
  }

  const exercise = library.data.find((e) => e.id === exerciseId);
  if (!exercise) {
    return (
      <PageMessage
        eyebrow="Exercise library"
        title="We couldn't find that exercise"
        headingLevel={1}
        actions={<ButtonLink to="/exercises">Back to the library</ButtonLink>}
      >
        <p>It may have been renamed or removed from the library.</p>
      </PageMessage>
    );
  }

  const d = exercise.dosage;
  return (
    <article className="app-page ex-detail">
      <Link to="/exercises" className="ex-back">
        <ChevronLeftIcon size={18} aria-hidden="true" />
        All exercises
      </Link>

      <header className="app-page__header">
        <p className="mg-eyebrow">
          {CATEGORY_LABELS[exercise.category]} · {LEVEL_LABELS[exercise.level]}
        </p>
        <h1 className="mg-display-m">{exercise.name}</h1>
        <p className="mg-body-l mg-muted">{exercise.summary}</p>
      </header>

      <div className="ex-detail__grid">
        <ExerciseDemo exercise={exercise} className="ex-detail__demo" />
        <dl className="app-facts ex-detail__facts">
          <div>
            <dt>Sets and reps</dt>
            <dd>{dosageText(d)}</dd>
          </div>
          <div>
            <dt>Rest</dt>
            <dd>{restText(d.restSec)}</dd>
          </div>
          <div>
            <dt>Targets</dt>
            <dd>{exercise.targets.map(tagLabel).join(', ')}</dd>
          </div>
          <div>
            <dt>Equipment</dt>
            <dd>{exercise.equipment.length > 0 ? exercise.equipment.join(', ') : 'None needed'}</dd>
          </div>
        </dl>
      </div>

      <section className="ex-section" aria-labelledby="ex-about">
        <h2 id="ex-about" className="mg-headline">
          About this exercise
        </h2>
        <p className="ex-prose">{exercise.description}</p>
      </section>

      <section className="ex-section" aria-labelledby="ex-steps">
        <h2 id="ex-steps" className="mg-headline">
          How to do it
        </h2>
        <ol className="ex-steps">
          {exercise.instructions.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </section>

      {exercise.precautions.length > 0 && (
        <section className="ex-section" aria-labelledby="ex-care">
          <h2 id="ex-care" className="mg-headline">
            Precautions
          </h2>
          <ul className="ex-precautions">
            {exercise.precautions.map((p, i) => (
              <li key={i}>
                <AlertIcon size={18} aria-hidden="true" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {exercise.reviewStatus !== 'approved' && (
        <p className="ex-review-note mg-body-s">
          <InfoIcon size={18} aria-hidden="true" />
          <span>Development draft: this exercise has not yet been reviewed by a qualified physiotherapist.</span>
        </p>
      )}
    </article>
  );
}
