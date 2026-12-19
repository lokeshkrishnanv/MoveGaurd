/** Routine adherence for recent days. Status is shown by shape and text, never colour alone. */
import type { AdherenceSummary } from '@moveguard/core';
import { CheckIcon } from '@moveguard/ui';
import { currentStreak } from '../dashboard/records';

const STATUS_TEXT = { completed: 'routine completed', partial: 'partly done', none: 'no routine' } as const;

/** Labels for a "YYYY-MM-DD" calendar-day key (already the person's day): formatted as that date, never shifted. */
function dayParts(date: string): { short: string; full: string } {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { short: date, full: date };
  return {
    short: d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }),
    full: d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
  };
}

export function AdherenceStrip({ summary, title = 'Last 7 days' }: { summary: AdherenceSummary; title?: string }) {
  const days = summary.byDay.slice(-7);
  // Same rule as the dashboard and Progress: a streak through yesterday still counts before today's session.
  const streak = currentStreak(summary);
  return (
    <div className="ex-adherence">
      <p className="mg-label">{title}</p>
      <ol className="ex-adherence__days">
        {days.map((d) => {
          const { short, full } = dayParts(d.date);
          return (
            <li key={d.date} className={`ex-day ex-day--${d.status}`}>
              <span className="ex-day__mark" aria-hidden="true">
                {d.status === 'completed' && <CheckIcon size={16} />}
              </span>
              <span className="ex-day__label" aria-hidden="true">
                {short}
              </span>
              <span className="mg-visually-hidden">
                {full}: {STATUS_TEXT[d.status]}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mg-body-s mg-muted">
        {summary.completedSessions} completed, {summary.partialSessions} partly done
        {streak > 0 ? `. Current streak: ${streak} ${streak === 1 ? 'day' : 'days'}.` : '.'}
      </p>
    </div>
  );
}
