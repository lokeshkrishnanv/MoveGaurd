/**
 * Plain-text summary of the Risk Passport report that is shown, for "Copy report summary" (no JSX). It contains only
 * what the report contains: identifying details appear only when the person ticked them (applyIncludeFlags), and no
 * record IDs, notes or free text are added.
 */
import type { PassportReport, RiskCategory } from '@moveguard/core';
import { riskSourceLabel } from '@moveguard/ui';
import { formatDate, plural, typeLabel } from '../dashboard/records';
import { ACTIVITY_LABELS, EXPERIENCE_LABELS } from './ReportView';

const CATEGORY_LABELS: Record<RiskCategory, string> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated' };
const CONFIDENCE_LABELS = { high: 'high', medium: 'medium', low: 'low' } as const;

type ReportAssessment = PassportReport['assessments'][number];

function resultText(a: ReportAssessment): string {
  if (a.risk.status !== 'scored' || typeof a.risk.score !== 'number') return 'no score (a retake is needed)';
  const category = a.risk.category ? `, ${CATEGORY_LABELS[a.risk.category]}` : '';
  return `score ${Math.round(a.risk.score)}${category} (${riskSourceLabel(a.risk.source)}), confidence ${CONFIDENCE_LABELS[a.risk.confidenceLevel] ?? 'low'}`;
}

function patternsText(a: ReportAssessment): string {
  if (a.tags.length === 0) return '';
  const names = a.tags.map((t) => (t.side ? `${t.label} (${t.side})` : t.label));
  return ` Patterns: ${names.join(', ')}.`;
}

export function reportSummaryText(report: PassportReport): string {
  const lines = ['MoveGuard Risk Passport: movement screening summary, not a diagnosis', `Created ${formatDate(report.generatedAt)}`];
  const s = report.subject;
  if (s.displayName) lines.push(`Name: ${s.displayName}`);
  if (s.activityContexts?.length) lines.push(`Activities: ${s.activityContexts.map((a) => ACTIVITY_LABELS[a] ?? a).join(', ')}`);
  if (s.experienceLevel) lines.push(`Experience level: ${EXPERIENCE_LABELS[s.experienceLevel]}`);
  lines.push('', `${plural(report.assessments.length, 'assessment')}, newest first:`);
  for (const a of report.assessments) {
    lines.push(`- ${typeLabel(a.type)}, ${formatDate(a.createdAt)}: ${resultText(a)}.${patternsText(a)}`);
  }
  lines.push('', `Completed routine sessions: ${report.routines.completedSessions}`, '', report.notice);
  return lines.join('\n');
}
