/**
 * Coaching cue catalog (shared with the API TTS allow-list via data/cues.json).
 * Only catalogued cue ids may be spoken; the API's TTS proxy rejects anything else.
 */
import type { CoachingCue, CueId } from './types';
import cueData from '../data/cues.json';

interface CueFile {
  version: string;
  cues: CoachingCue[];
}

const DATA = cueData as CueFile;

/** Version of the cue catalog (data/cues.json). */
export const CUES_VERSION: string = DATA.version;

const BY_ID: ReadonlyMap<string, CoachingCue> = new Map(DATA.cues.map((c) => [c.id, c]));

/** All catalogued cues (copies), in catalog order. */
export function listCues(): CoachingCue[] {
  return DATA.cues.map((c) => ({ ...c }));
}

/** A catalogued cue by id, or undefined for unknown ids. */
export function getCue(id: CueId): CoachingCue | undefined {
  const c = BY_ID.get(id);
  return c ? { ...c } : undefined;
}

/** Cue id announcing a completed rep count ("That's three."), or the generic "Rep counted." beyond the catalog. */
export function repCountCueId(count: number): CueId {
  return Number.isInteger(count) && BY_ID.has(`rep_${count}`) ? `rep_${count}` : 'rep_counted';
}
