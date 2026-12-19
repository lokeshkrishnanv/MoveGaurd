import type { AssessmentRecord } from '@moveguard/core';
import { ScoreDial } from '@moveguard/ui';
import { ButtonLink } from '../../../components/ButtonLink';
import { buildRetake } from './resultsModel';

/** Retake-required record: no score, exactly why, and how to fix the setup. */
export function RetakeSection({ record }: { record: AssessmentRecord }) {
  const retake = buildRetake(record);
  if (!retake) return null;
  return (
    <section className="res-retake" aria-labelledby="res-retake-title">
      <div className="res-retake__dial">
        <ScoreDial status="retake_required" source={record.risk.source} size={160} title="Movement screening score" />
      </div>
      <div className="res-retake__body">
        <h2 id="res-retake-title" className="mg-headline">
          Why we need a retake
        </h2>
        <ul className="res-reasons">
          {retake.reasons.map((r) => (
            <li key={r.id}>
              <h3 className="mg-title">{r.title}</h3>
              <p>{r.detail}</p>
            </li>
          ))}
        </ul>
        {retake.factors.length > 0 && (
          <>
            <h3 className="mg-title">What the tracking showed</h3>
            <ul className="res-list">
              {retake.factors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </>
        )}
        <h3 className="mg-title">{retake.movementFirst ? 'What to change next time' : 'How to fix your setup'}</h3>
        <ol className="res-list res-list--numbered">
          {[...retake.fixes, ...retake.cameraSetup].map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ol>
        <div className="res-actions-row">
          <ButtonLink to={`/assess/${record.type}`}>Retake this assessment</ButtonLink>
        </div>
      </div>
    </section>
  );
}
