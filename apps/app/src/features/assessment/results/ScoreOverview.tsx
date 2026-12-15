import type { AssessmentRecord } from '@moveguard/core';
import { ConfidenceMeter, Disclosure, RiskBadge, ScoreDial, riskSourceLabel } from '@moveguard/ui';
import { confidenceFactors, confidenceSummary, formatDate } from './resultsModel';

/** Overall score with its source and limitations, tracking confidence, and a clinician review when present. */
export function ScoreOverview({ record }: { record: AssessmentRecord }) {
  const { risk, features } = record;
  const factors = confidenceFactors(features.tracking, record.type, record.view);
  const sourceLabel = riskSourceLabel(risk.source, risk.modelVersion);

  return (
    <section className="res-overview" aria-labelledby="res-overview-title">
      <h2 id="res-overview-title" className="mg-visually-hidden">
        Score and confidence
      </h2>
      <div className="res-overview__score">
        <ScoreDial
          status="scored"
          score={risk.score ?? null}
          category={risk.category ?? null}
          source={risk.source}
          modelVersion={risk.modelVersion ?? null}
          size={196}
          title="Movement screening score"
        />
        <Disclosure summary="What this score means" headingLevel={3} className="res-overview__about">
          <p>
            The score runs from 0 to 100. Higher numbers mean more of the movement patterns this screening looks for. It is
            not an injury probability and it is not a diagnosis.
          </p>
          <p>Source: {sourceLabel}.</p>
          <ul className="res-list">
            {risk.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Disclosure>
      </div>

      <div className="res-overview__confidence">
        <h3 className="mg-title">Confidence</h3>
        <ConfidenceMeter level={risk.confidenceLevel} value={risk.confidence} label="Tracking confidence" />
        <p className="mg-body-s">{confidenceSummary(features.tracking)}</p>
        {factors.length > 0 ? (
          <>
            <p className="mg-label">What lowered it</p>
            <ul className="res-list mg-body-s">
              {factors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mg-body-s mg-muted">Nothing notable lowered the tracking confidence in this recording.</p>
        )}
      </div>

      {record.review && (
        <div className="res-overview__review" role="group" aria-labelledby="res-review-title">
          <h3 id="res-review-title" className="mg-title">
            Reviewed by your physiotherapist
          </h3>
          <p className="mg-body-s mg-muted">
            {record.review.reviewerLabel} · {formatDate(record.review.createdAt)}
          </p>
          {record.review.decision === 'agree' ? (
            <p>They agreed with this result.</p>
          ) : (
            <div className="res-overview__override">
              <p>They adjusted the category to</p>
              {record.review.overrideCategory ? (
                <RiskBadge category={record.review.overrideCategory} srPrefix="Reviewed category" />
              ) : (
                <span>a different category</span>
              )}
            </div>
          )}
          <blockquote className="res-quote">{record.review.rationale}</blockquote>
          <p className="mg-body-s mg-muted">The original result above is unchanged.</p>
        </div>
      )}
    </section>
  );
}
