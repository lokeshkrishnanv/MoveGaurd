import type { AssessmentRecord } from '@moveguard/core';
import { buildPatterns, type SeverityWord } from './resultsModel';
import { ResultSection } from './ResultSection';

const SEVERITY_STEPS: Readonly<Record<SeverityWord, number>> = { Mild: 1, Clear: 2, Strong: 3 };

/** Detected movement patterns with side, severity wording, the observation and the related measurements. */
export function PatternList({ record }: { record: AssessmentRecord }) {
  const patterns = buildPatterns(record);
  return (
    <ResultSection
      id="res-patterns"
      title="Movement patterns"
      intro="Patterns that stood out above the screening thresholds. Severity describes how far past the threshold a measurement was, not how serious it is."
    >
      {patterns.length === 0 ? (
        <p className="mg-body-l">No movement patterns stood out above the screening thresholds in this recording.</p>
      ) : (
        <ol className="res-patterns">
          {patterns.map((p) => (
            <li key={p.key} className="res-pattern">
              <div className="res-pattern__head">
                <h3 className="mg-title res-pattern__title">{p.label}</h3>
                <span className="res-pattern__meta mg-label">
                  <span>{p.sideText}</span>
                  <span className="res-severity" data-level={SEVERITY_STEPS[p.severity]}>
                    <span className="res-severity__pips" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    {p.severity} pattern
                  </span>
                </span>
              </div>
              <p className="mg-body-l res-pattern__obs">{p.observation}</p>
              <p className="mg-body-s mg-muted">{p.context}</p>
              {p.metrics.length > 0 && (
                <dl className="res-pattern__metrics">
                  {p.metrics.map((m) => (
                    <div key={m.label}>
                      <dt className="mg-body-s">{m.label}</dt>
                      <dd className="mg-data">{m.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ol>
      )}
    </ResultSection>
  );
}
