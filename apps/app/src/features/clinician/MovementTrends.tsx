/**
 * Movement trends across a shared athlete's assessments (clinician view): the score per assessment type and one
 * measurement over time, drawn with the progress page's charts. A chart appears only when two real values exist;
 * otherwise the section says plainly that there is not enough data yet.
 */
import { useMemo, useState } from 'react';
import type { AssessmentType, PassportReport } from '@moveguard/core';
import { RISK_SCORE_BANDS, SegmentedControl, Select, TrendChart } from '@moveguard/ui';
import { plural, typeLabel } from '../dashboard/records';
import { compactMetricValue, scoreTrend, unitAxisLabel } from '../progress/progressModel';
import { MIN_TREND_POINTS, latestScoredType, reportMeasurementTrend, reportMetricOptions, reportSummaries, reportTypes } from './clinicianTrends';
import '../progress/progress.css';

export function MovementTrends({ report }: { report: PassportReport }) {
  const summaries = useMemo(() => reportSummaries(report), [report]);
  const types = useMemo(() => reportTypes(report), [report]);

  return (
    <section className="rec-section" aria-labelledby="clin-trends-title">
      <div className="rec-section__head">
        <div>
          <h2 id="clin-trends-title" className="mg-headline">
            Movement trends
          </h2>
          <p className="mg-body-s mg-muted">
            From the shared assessments only. Retakes are not plotted, and a chart needs at least two results of the same type.
          </p>
        </div>
      </div>
      {types.length === 0 ? (
        <p className="rec-progress__nodata mg-body-s">
          <strong>No data yet.</strong> No assessments are shared, so there is nothing to chart.
        </p>
      ) : (
        <>
          <div className="rec-progress__charts">
            {types.map((type) => {
              const trend = scoreTrend(summaries, type);
              const label = typeLabel(type);
              const notes = [
                trend.retakeCount ? `${plural(trend.retakeCount, 'retake')} not shown` : null,
                trend.gapCount ? `${plural(trend.gapCount, 'assessment')} without a score shown as a gap` : null,
              ].filter(Boolean);
              return (
                <article key={type} className="rec-progress__chart">
                  <h3 className="mg-title">{label} score</h3>
                  {trend.scoredCount >= MIN_TREND_POINTS ? (
                    <TrendChart
                      title={`${label} movement screening score`}
                      series={[{ id: `${type}-score`, label: 'Score', points: trend.points }]}
                      yDomain={[0, 100]}
                      yLabel="Score"
                      bands={RISK_SCORE_BANDS}
                      formatValue={(v) => String(Math.round(v))}
                      height={200}
                    />
                  ) : (
                    <p className="rec-progress__nodata mg-body-s">
                      <strong>Not enough data yet.</strong>{' '}
                      {trend.scoredCount === 1 ? `One scored ${label.toLowerCase()} assessment is shared.` : `No scored ${label.toLowerCase()} assessment is shared.`}{' '}
                      A trend needs two.
                    </p>
                  )}
                  {notes.length > 0 && <p className="mg-body-s mg-muted">{notes.join('. ')}.</p>}
                </article>
              );
            })}
          </div>
          <p className="mg-body-s mg-muted">Scores run from 0 to 100; a lower score means fewer movement concerns were seen.</p>
          <MeasurementTrend report={report} types={types} />
        </>
      )}
    </section>
  );
}

function MeasurementTrend({ report, types }: { report: PassportReport; types: AssessmentType[] }) {
  // Like the progress page: start with the type of the latest shared assessment that has a result.
  const [chosenType, setChosenType] = useState<AssessmentType>(() => latestScoredType(report) ?? types[0]!);
  const type = types.includes(chosenType) ? chosenType : types[0]!;
  const options = useMemo(() => reportMetricOptions(report, type), [report, type]);
  const [metricId, setMetricId] = useState('');
  const option = options.find((o) => o.id === metricId) ?? options[0];
  const label = typeLabel(type);
  const trend = option ? reportMeasurementTrend(report, type, option) : null;

  return (
    <div className="rec-progress__sub">
      <h3 className="mg-title">Measurement over time</h3>
      {types.length > 1 && (
        <div className="rec-progress__switch">
          <SegmentedControl
            aria-label="Assessment type"
            options={types.map((t) => ({ value: t, label: typeLabel(t) }))}
            value={type}
            onChange={(v) => {
              setChosenType(v as AssessmentType);
              setMetricId('');
            }}
          />
        </div>
      )}
      {!option || !trend ? (
        <p className="rec-progress__nodata mg-body-s">
          <strong>Not enough data yet.</strong> No {label.toLowerCase()} measurements in the shared assessments were recorded clearly enough to chart.
        </p>
      ) : (
        <>
          <Select
            label="Measurement"
            value={option.id}
            onChange={(e) => setMetricId(e.target.value)}
            options={options.map((o) => ({ value: o.id, label: o.sided ? `${o.label}, left and right` : o.label }))}
            fieldClassName="rec-progress__select"
          />
          {trend.measuredCount >= MIN_TREND_POINTS ? (
            <TrendChart
              title={`${label}: ${option.label}`}
              series={trend.series}
              yLabel={unitAxisLabel(option.unit)}
              formatValue={(v) => compactMetricValue(v, option.unit)}
              height={220}
              showLegend={option.sided}
              description={option.unit === 'll' ? "LL means leg lengths, measured from the athlete's own body in the recording." : undefined}
            />
          ) : (
            <p className="rec-progress__nodata mg-body-s">
              <strong>Not enough data yet.</strong> {option.label} was measured in {plural(trend.measuredCount, 'shared assessment')}. A trend needs
              two.
            </p>
          )}
        </>
      )}
    </div>
  );
}
