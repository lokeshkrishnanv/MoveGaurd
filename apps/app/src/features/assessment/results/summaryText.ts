/**
 * Plain-text summary of one assessment for "Copy summary" (to paste into a message or notes, e.g. for a
 * physiotherapist). Built only from what the results page shows; no names, IDs or links.
 */
import type { AssessmentRecord, RiskCategory } from '@moveguard/core';
import { ASSESSMENT_NAMES, buildPatterns, formatDateTime, isRetake } from './resultsModel';

const CATEGORY_LABEL: Readonly<Record<RiskCategory, string>> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated' };

export function buildSummaryText(
  record: Pick<AssessmentRecord, 'type' | 'createdAt' | 'risk' | 'explanation' | 'features' | 'painReported' | 'status'>,
): string {
  const lines: string[] = [`MoveGuard ${ASSESSMENT_NAMES[record.type].toLowerCase()} assessment, ${formatDateTime(record.createdAt)}`];
  const { risk } = record;
  if (!isRetake(record) && risk.status === 'scored' && typeof risk.score === 'number') {
    const category = risk.category ? `, category ${CATEGORY_LABEL[risk.category]}` : '';
    lines.push(`Movement screening score: ${Math.round(risk.score)} of 100${category}. Tracking confidence: ${risk.confidenceLevel}.`);
    lines.push('Higher scores mean more of the movement patterns this screening looks for. It is not an injury probability or a diagnosis.');
  } else {
    lines.push('Not scored: the recording was not reliable enough, so a new recording is needed.');
  }
  if (record.painReported) {
    lines.push('Pain was reported before this assessment. Speak with a qualified healthcare professional before relying on this result.');
  }
  lines.push('', record.explanation.summary);
  const patterns = buildPatterns(record);
  if (patterns.length) {
    lines.push('', 'Patterns seen:');
    for (const p of patterns) lines.push(`- ${p.label} (${p.sideText.toLowerCase()}, ${p.severity.toLowerCase()}): ${p.observation}`);
  }
  if (record.explanation.nextSteps.length) {
    lines.push('', 'Next steps:');
    for (const s of record.explanation.nextSteps) lines.push(`- ${s}`);
  }
  if (record.explanation.disclaimer) lines.push('', record.explanation.disclaimer);
  return lines.join('\n');
}
