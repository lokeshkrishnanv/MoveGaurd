/** Static site-search index built from the same content modules the pages render. */
import { CAPABILITIES, HOW_STEPS, PRIVACY_POINTS, SECTIONS } from '../sections/content';
import { FAQ_ITEMS, faqAnchor } from '../sections/faqContent';
import { PRIVACY_SECTIONS, TERMS_SECTIONS, type LegalSection } from '../pages/legalContent';

export type SearchKind = 'section' | 'capability' | 'faq' | 'legal';

export interface SearchEntry {
  /** Unique id (also used for the option element id) */
  id: string;
  kind: SearchKind;
  title: string;
  text: string;
  /** Where the result lives, shown as context ("FAQ", "Privacy policy") */
  context: string;
  /** Route path */
  path: string;
  /** Element id on that route */
  hash: string;
}

function legalEntries(sections: readonly LegalSection[], path: string, context: string, prefix: string): SearchEntry[] {
  return sections.map((s) => ({
    id: `${prefix}-${s.id}`,
    kind: 'legal' as const,
    title: s.title,
    text: s.blocks.map((b) => (b.kind === 'p' ? b.text : b.items.join(' '))).join(' '),
    context,
    path,
    hash: s.id,
  }));
}

export function buildSearchIndex(): SearchEntry[] {
  const entries: SearchEntry[] = [];
  entries.push({
    id: 'section-movement-analysis',
    kind: 'section',
    title: 'Movement analysis',
    text: 'How a camera frame becomes body keypoints, measurements and a movement report, step by step.',
    context: 'Section',
    path: '/',
    hash: 'movement-analysis',
  });
  for (const s of Object.values(SECTIONS)) {
    entries.push({ id: `section-${s.id}`, kind: 'section', title: s.title, text: `${s.eyebrow}. ${s.summary}`, context: s.eyebrow, path: '/', hash: s.id });
  }
  for (const c of CAPABILITIES) {
    entries.push({ id: `capability-${c.id}`, kind: 'capability', title: c.title, text: c.text, context: 'Capability', path: '/', hash: `capability-${c.id}` });
  }
  HOW_STEPS.forEach((step, i) => {
    entries.push({ id: `how-${i + 1}`, kind: 'section', title: step.title, text: step.text, context: `How it works, step ${i + 1}`, path: '/', hash: 'how-it-works' });
  });
  PRIVACY_POINTS.forEach((pt, i) => {
    entries.push({ id: `privacy-point-${i + 1}`, kind: 'section', title: pt.title, text: pt.text, context: 'Privacy and responsible AI', path: '/', hash: 'privacy' });
  });
  for (const f of FAQ_ITEMS) {
    entries.push({ id: `faq-${f.slug}`, kind: 'faq', title: f.question, text: f.answer.join(' '), context: 'FAQ', path: '/', hash: faqAnchor(f.slug) });
  }
  entries.push(...legalEntries(PRIVACY_SECTIONS, '/privacy', 'Privacy policy', 'privacy'));
  entries.push(...legalEntries(TERMS_SECTIONS, '/terms', 'Terms of service', 'terms'));
  return entries;
}

let cached: SearchEntry[] | null = null;
export function getSearchIndex(): SearchEntry[] {
  return (cached ??= buildSearchIndex());
}
