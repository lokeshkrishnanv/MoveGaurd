/**
 * What /api/tts may speak. The owner has a small, fixed ElevenLabs quota (docs/briefs/app-ai.md, "ElevenLabs credit
 * budget"), so only the explanation summary is spoken: whole sentences from its start, at most SPEECH_MAX_CHARS once
 * unit symbols are spelled out, because ElevenLabs bills the expanded text. /api/coach signs exactly this text and
 * /api/tts checks the expanded length again before it calls ElevenLabs.
 */

export const SPEECH_MAX_CHARS = 300;

/** Deterministic, meaning-preserving rewrite of unit symbols so they are read naturally (applied after verification). */
export function toSpeakable(text: string): string {
  return text
    .replace(/(\d)\s*°/g, '$1 degrees')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/torso lengths\/s²/g, 'torso lengths per second squared')
    .replace(/(\d) spm\b/g, '$1 steps per minute')
    .replace(/(\d) s\b/g, '$1 seconds');
}

const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

/**
 * The spoken form of an explanation summary: as many whole sentences from its start as fit in `max` characters after
 * toSpeakable(). Returns '' when even the first sentence is too long; the explanation is then not offered as speech.
 */
export function buildSpeechText(summary: string, max: number = SPEECH_MAX_CHARS): string {
  const trimmed = summary.trim();
  if (!trimmed) return '';
  let out = '';
  for (const part of sentence(trimmed).split(/(?<=[.!?])\s+/)) {
    const next = out ? `${out} ${part}` : part;
    if (toSpeakable(next).length > max) break;
    out = next;
  }
  return out;
}
