import type { QualityCheckResult, QualityReport } from '@moveguard/core';
import { CHECK_LABELS, STATUS_WORD } from './copy';

/** Shape + word for every status, never colour alone. */
function StatusMark({ status }: { status: QualityCheckResult['status'] }) {
  const common = { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': true as const, className: `cap-mark cap-mark--${status}` };
  switch (status) {
    case 'pass':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="6" />
          <path d="M4 7.2 6.1 9.2 10 5" fill="none" />
        </svg>
      );
    case 'warn':
      return (
        <svg {...common}>
          <path d="M7 1.5 13 12.5H1Z" />
          <path d="M7 5.5v3.2M7 10.2v.3" fill="none" />
        </svg>
      );
    case 'fail':
      return (
        <svg {...common}>
          <rect x="1.5" y="1.5" width="11" height="11" rx="1" />
          <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" fill="none" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" strokeDasharray="2.5 2" fill="none" />
        </svg>
      );
  }
}

/** The first warning (advice that does not block) with a fix, in gate priority order. */
export function firstWarning(report: QualityReport | null): QualityCheckResult | null {
  return report?.checks.find((c) => c.status === 'warn' && !!c.fix) ?? null;
}

export function QualityChecklist({ report }: { report: QualityReport | null }) {
  if (!report) return null;
  return (
    <ul className="cap-checks" aria-label="Camera checks">
      {report.checks.map((c) => (
        <li key={c.id} className={`cap-check cap-check--${c.status}`}>
          <StatusMark status={c.status} />
          <span className="cap-check__label">{CHECK_LABELS[c.id]}</span>
          <span className="cap-check__status">
            <span className="mg-visually-hidden">{STATUS_WORD[c.status]}: </span>
            {c.message}
            {!c.required && c.status !== 'pass' ? ' (advice only)' : ''}
          </span>
          {(c.status === 'warn' || c.status === 'fail') && c.fix && <span className="cap-check__fix">{c.fix}</span>}
        </li>
      ))}
    </ul>
  );
}
