/** Movement error tag catalog (data/error_tags.json). */
import type { ErrorTagDefinition, ErrorTagId } from '../types';
import tagData from '../../data/error_tags.json';

/** Catalog entry; `observationNoSide` is used when a tag carries no side. Placeholders: {side}, {value}, {phase}. */
export interface ErrorTagEntry extends ErrorTagDefinition {
  observationNoSide?: string;
}

interface TagFile {
  version: string;
  tags: ErrorTagEntry[];
}

const DATA = tagData as TagFile;
export const ERROR_TAGS_VERSION: string = DATA.version;
const BY_ID = new Map<ErrorTagId, ErrorTagEntry>(DATA.tags.map((t) => [t.id, t]));

const copy = (t: ErrorTagEntry): ErrorTagEntry => ({ ...t, exerciseTargets: [...t.exerciseTargets] });

export function getErrorTag(id: ErrorTagId): ErrorTagEntry {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`Unknown error tag: ${String(id)}`);
  return copy(t);
}

export function listErrorTags(): ErrorTagEntry[] {
  return DATA.tags.map(copy);
}
