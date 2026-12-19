import type { AdherenceSummary } from '@moveguard/core';
import './adherence.css';

const STATUS_LABEL: Record<AdherenceSummary['byDay'][number]['status'], string> = {
  completed: 'Completed',
  partial: 'Partly completed',
  none: 'No session',
};

const utcDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * "Mon 14 Dec" for a "YYYY-MM-DD" calendar-day key. Keys are already the person's calendar days (device time zone
 * on this device), so the date is formatted as written and never shifted into another zone.
 */
export function formatUtcDay(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  return Number.isFinite(d.getTime()) ? utcDay.format(d) : key;
}

export interface AdherenceStripProps {
  byDay: AdherenceSummary['byDay'];
  /** Caption of the accessible table, e.g. "Routine sessions, last 28 days" */
  caption: string;
  /** Visible table instead of a visually hidden one */
  showTable?: boolean;
  compact?: boolean;
}

/**
 * One cell per day, oldest first. Status is carried by shape and fill (full, half, outline) and by the table,
 * never by colour alone. The strip itself is decorative for assistive technology; the table holds the data.
 */
export function AdherenceStrip({ byDay, caption, showTable = false, compact = false }: AdherenceStripProps) {
  if (!byDay.length) return null;
  return (
    <div className={compact ? 'rec-adh rec-adh--compact' : 'rec-adh'}>
      <div className="rec-adh__strip" aria-hidden="true">
        {byDay.map((d) => (
          <span key={d.date} className={`rec-adh__cell rec-adh__cell--${d.status}`} title={`${formatUtcDay(d.date)}: ${STATUS_LABEL[d.status]}`} />
        ))}
      </div>
      {!compact && (
        <div className="rec-adh__axis mg-body-s mg-muted" aria-hidden="true">
          <span>{formatUtcDay(byDay[0].date)}</span>
          <span>Today</span>
        </div>
      )}
      {!compact && (
        <ul className="rec-adh__legend mg-body-s" aria-hidden="true">
          <li>
            <span className="rec-adh__cell rec-adh__cell--completed" /> Completed
          </li>
          <li>
            <span className="rec-adh__cell rec-adh__cell--partial" /> Partly completed
          </li>
          <li>
            <span className="rec-adh__cell rec-adh__cell--none" /> No session
          </li>
        </ul>
      )}
      <div className={showTable ? 'rec-adh__table-wrap' : 'mg-visually-hidden'}>
        <table className="rec-table">
          <caption className={showTable ? 'mg-label' : undefined}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Routine</th>
            </tr>
          </thead>
          <tbody>
            {[...byDay].reverse().map((d) => (
              <tr key={d.date}>
                <th scope="row">{formatUtcDay(d.date)}</th>
                <td>{STATUS_LABEL[d.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
