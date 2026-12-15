/** Site-search matching: every query word must match the start of a word; titles weigh more than text. */
import type { SearchEntry, SearchKind } from './searchIndex';

export type Range = readonly [start: number, end: number];

export interface SearchHit {
  entry: SearchEntry;
  score: number;
  titleRanges: Range[];
  snippet: string;
  snippetRanges: Range[];
}

const KIND_BONUS: Record<SearchKind, number> = { section: 3, capability: 2, faq: 2, legal: 0 };

export function tokenize(query: string): string[] {
  return Array.from(new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 0))).slice(0, 8);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Ranges where a token starts a word (case-insensitive). */
export function findRanges(text: string, tokens: readonly string[]): Range[] {
  const ranges: Range[] = [];
  for (const token of tokens) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(token)})`, 'giu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const start = m.index + m[1]!.length;
      ranges.push([start, start + m[2]!.length]);
      if (re.lastIndex === m.index) re.lastIndex++;
    }
  }
  return mergeRanges(ranges);
}

export function mergeRanges(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function hasWordPrefix(text: string, token: string): boolean {
  return findRanges(text, [token]).length > 0;
}

/** A window of the text around the first match, cut at word boundaries. */
export function makeSnippet(text: string, tokens: readonly string[], size = 150): { snippet: string; ranges: Range[] } {
  const first = findRanges(text, tokens)[0];
  let start = 0;
  if (first && first[0] > size * 0.35) {
    start = text.lastIndexOf(' ', first[0] - Math.floor(size * 0.3));
    start = start < 0 ? 0 : start + 1;
  }
  let end = Math.min(text.length, start + size);
  if (end < text.length) {
    const cut = text.lastIndexOf(' ', end);
    if (cut > start) end = cut;
  }
  const body = text.slice(start, end);
  const prefix = start > 0 ? '… ' : '';
  const suffix = end < text.length ? ' …' : '';
  const snippet = prefix + body + suffix;
  return { snippet, ranges: findRanges(snippet, tokens) };
}

export function searchEntries(index: readonly SearchEntry[], query: string, limit = 8): SearchHit[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];
  const phrase = query.trim().toLowerCase();
  const hits: SearchHit[] = [];
  for (const entry of index) {
    let score = 0;
    let ok = true;
    for (const token of tokens) {
      const inTitle = hasWordPrefix(entry.title, token);
      const inText = inTitle || hasWordPrefix(entry.text, token) || hasWordPrefix(entry.context, token);
      if (!inTitle && !inText) {
        ok = false;
        break;
      }
      score += inTitle ? 10 : 2;
    }
    if (!ok) continue;
    if (phrase.length > 2 && entry.title.toLowerCase().includes(phrase)) score += 15;
    score += KIND_BONUS[entry.kind];
    const { snippet, ranges } = makeSnippet(entry.text, tokens);
    hits.push({ entry, score, titleRanges: findRanges(entry.title, tokens), snippet, snippetRanges: ranges });
  }
  hits.sort((a, b) => b.score - a.score || a.entry.title.length - b.entry.title.length);
  return hits.slice(0, limit);
}

/** Splits text into plain and highlighted parts for rendering. */
export function highlightParts(text: string, ranges: readonly Range[]): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  let pos = 0;
  for (const [s, e] of ranges) {
    if (s > pos) parts.push({ text: text.slice(pos, s), match: false });
    parts.push({ text: text.slice(s, e), match: true });
    pos = e;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), match: false });
  return parts;
}
