import type { AssessmentRecord, MetricUnit } from '@moveguard/core';
import { formatMetricValue } from '@moveguard/core';
import { InfoIcon, SymmetryBar, Tooltip } from '@moveguard/ui';
import { buildMetricGroups, buildSymmetryItems, sideWord, type MetricRow } from './resultsModel';
import { ResultSection } from './ResultSection';

function Row({ row }: { row: MetricRow }) {
  return (
    <tr className={row.flagged ? 'res-metric res-metric--flagged' : 'res-metric'}>
      <th scope="row">
        <span className="res-metric__label">
          {row.label}
          <Tooltip content={row.help}>
            <button type="button" className="res-help" aria-label={`About ${row.label}`}>
              <InfoIcon size={16} />
            </button>
          </Tooltip>
        </span>
        {row.flagged && <span className="res-flag mg-label">Stood out</span>}
        {row.reportedOnly && <span className="res-note mg-body-s mg-muted">Reported only, not scored</span>}
        {row.note && <span className="res-note mg-body-s">{row.note}</span>}
      </th>
      <td>
        <ul className="res-metric__cells">
          {row.cells.map((c, i) => (
            <li key={c.side ?? i} className={c.value === null ? 'res-cell res-cell--missing' : 'res-cell'}>
              {c.side && <span className="res-cell__side mg-label">{sideWord(c.side)}</span>}
              <span className="mg-data res-cell__value">{c.text}</span>
              {c.reason && <span className="mg-body-s mg-muted res-cell__reason">{c.reason}</span>}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

const fmt = (unit: MetricUnit) => (v: number) => formatMetricValue(v, unit);

/** Measurement groups with units, short explanations and "Not measured" reasons, plus left/right bars. */
export function Measurements({ record }: { record: AssessmentRecord }) {
  const tags = record.risk.status === 'scored' ? record.risk.tags : [];
  const groups = buildMetricGroups(record.features, tags);
  const symmetry = buildSymmetryItems(record.features);

  return (
    <ResultSection
      id="res-measurements"
      title="Measurements"
      intro="Values are the typical result across your valid repetitions. Select the info buttons for what each one means."
    >
      {symmetry.length > 0 && (
        <div className="res-symmetry">
          <h3 className="mg-title">Your two sides compared</h3>
          {symmetry.map((s) => (
            <SymmetryBar key={s.id} label={s.label} left={s.left} right={s.right} kind="values" formatValue={fmt(s.unit)} showLabel />
          ))}
        </div>
      )}
      {groups.map((g) => (
        <div key={g.id} className="res-group">
          <h3 className="mg-title">{g.title}</h3>
          <p className="mg-body-s mg-muted">{g.intro}</p>
          <table className="res-metrics">
            <caption className="mg-visually-hidden">{g.title} measurements</caption>
            <thead className="mg-visually-hidden">
              <tr>
                <th scope="col">Measurement</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <Row key={r.id} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </ResultSection>
  );
}
