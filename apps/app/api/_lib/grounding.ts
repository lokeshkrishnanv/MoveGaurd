/**
 * Server-side validation of model output (docs/ANALYSIS_SPEC.md §11). Output is rejected when it mentions a tag that
 * was not produced, a number that is not in the measurements (within rounding tolerance), an exercise outside the
 * library, an amount or frequency of training, banned diagnostic or treatment language, links, or breaks the length
 * limits. Every check runs on normalizeForChecks() text. The caller retries once, then falls back.
 */
import { EXERCISES } from './ai-data.generated.js';
import type { CoachAssessmentWire, SideWire } from './coach-input.js';
import { cleanText } from './coach-input.js';
import type { ErrorTagIdWire } from './catalog.js';

export const OUTPUT_LIMITS = {
  summaryChars: 600,
  observationChars: 280,
  observations: 6,
  nextStepChars: 240,
  nextSteps: 4,
  answerChars: 700,
} as const;

export type Problem =
  | 'schema'
  | 'length'
  | 'unknown_tag'
  | 'side_mismatch'
  | 'ungrounded_number'
  | 'banned_language'
  | 'foreign_exercise'
  | 'dosage'
  | 'link';

export interface ExplanationOut {
  summary: string;
  observations: { tagId: ErrorTagIdWire; side?: SideWire; text: string }[];
  nextSteps: string[];
}

export interface AnswerOut {
  answer: string;
  declined: boolean;
  declineReason: 'none' | 'medical' | 'unrelated';
}

export type Checked<T> = { ok: true; value: T } | { ok: false; problems: Problem[] };

// ── Normalisation ──────────────────────────────────────────────────────────

/** Letters from other scripts that look like Latin ones (Cyrillic, Greek, Armenian, Latin variants). */
const CONFUSABLES: Readonly<Record<string, string>> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', ѕ: 's', і: 'i', ј: 'j', ԁ: 'd', һ: 'h', ӏ: 'l', ԛ: 'q', ԝ: 'w',
  ѵ: 'v', к: 'k', ү: 'y', ғ: 'f', ԍ: 'g', ɡ: 'g', ı: 'i', ȷ: 'j', ɑ: 'a', ɩ: 'i', ʋ: 'v', օ: 'o', ս: 'u', ց: 'g', հ: 'h',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', Ѕ: 'S', І: 'I', Ј: 'J',
  Ү: 'Y', Һ: 'H', Ӏ: 'I', Ԛ: 'Q', Ԝ: 'W', Ԁ: 'D',
  α: 'a', ο: 'o', ν: 'v', ρ: 'p', ι: 'i', κ: 'k', υ: 'u', χ: 'x', ε: 'e', γ: 'y', τ: 't', ω: 'w',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
};
const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLES).join('')}]`, 'g');

/**
 * The form of a text every keyword and safety check runs on (never shown): compatibility forms folded (NFKD, so
 * fullwidth or styled letters and digits become plain ones), accents and other combining marks removed, invisible
 * format characters removed, look-alike letters from other scripts folded to Latin, dashes and apostrophes unified and
 * whitespace collapsed. The unit "/s²" is kept as words so its superscript is not read as a number.
 */
export function normalizeForChecks(text: string): string {
  return text
    .replace(/(\/s|\bs)²/g, '$1 squared')
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(CONFUSABLE_RE, (ch) => CONFUSABLES[ch] ?? ch)
    .replace(/\p{Pd}/gu, '-')
    .replace(/[\u2018\u2019\u02bc\u2032`]/g, "'")
    .replace(/\s+/g, ' ');
}

// ── Numbers ────────────────────────────────────────────────────────────────

/** Numbers the model may write: measured values (and ratios as percentages) and the screening score scale. */
export function allowedNumbers(a: CoachAssessmentWire): number[] {
  const out: number[] = [];
  for (const m of a.metrics) {
    if (m.value === null) continue;
    out.push(Math.abs(m.value));
    if (m.unit === 'ratio') out.push(Math.abs(m.value * 100));
  }
  if (a.risk.status === 'scored' && typeof a.risk.score === 'number') out.push(a.risk.score, 0, 100);
  return out;
}

/** Returns the digit strings in `text` that do not match an allowed number at the precision written. */
export function findUngroundedNumbers(text: string, allowed: readonly number[]): string[] {
  const bad: string[] = [];
  for (const match of normalizeForChecks(text).matchAll(/\d+(?:\.\d+)?/g)) {
    const s = match[0];
    const n = Number(s);
    const decimals = s.includes('.') ? s.split('.')[1].length : 0;
    const tolerance = 0.5 * 10 ** -decimals + 1e-9;
    if (!allowed.some((v) => Math.abs(n - v) <= tolerance)) bad.push(s);
  }
  return bad;
}

// ── Language ───────────────────────────────────────────────────────────────

/**
 * ANALYSIS_SPEC §11 list plus clinical terms that would read as a diagnosis, any talk of injury (prediction, risk or
 * prevention), medication, advice to train through pain or to skip a professional, and claims about MoveGuard's data
 * handling. Checked on normalizeForChecks() text.
 */
const BANNED: readonly RegExp[] = [
  /\bdiagnos\w*/i,
  /\binjur\w*/i,
  /\btears?\b/i,
  /\btorn\b/i,
  /\bruptur\w*/i,
  /\bdiseases?\b/i,
  /\bguarantee\w*/i,
  /\bcur(e|es|ed|ing)\b/i,
  /\btreat\w*/i,
  /\bsprain\w*/i,
  /\bstrained\b/i,
  /\b(muscle|hamstring|groin|calf|back) strains?\b/i,
  /\bfractur\w*/i,
  /\bdislocat\w*/i,
  /\bsyndrome\w*/i,
  /\btend[io]n(itis|osis|opathy)\b/i,
  /\btendinopathy\b/i,
  /\barthritis\b/i,
  /\bbursitis\b/i,
  /\bfasciitis\b/i,
  /\bsciatica\b/i,
  /\bhernia\w*/i,
  /\binflamm\w*/i,
  /\bdegenerat\w*/i,
  /\bdamag(e|ed|es|ing)\b/i,
  /\b(acl|mcl|pcl)\b/i,
  /\bmenisc\w*/i,
  /\bligaments?\b/i,
  /\bcartilage\b/i,
  /\bpatell?o-?femoral\b/i,
  /\b(runner|jumper)'?s knee\b/i,
  /\bshin splints?\b/i,
  /\bmedical condition/i,
  /\brehab\w*/i,
  /\bprobabilit\w*/i,
  /\blikelihood\b/i,
  /\brisks? of\b/i,
  /\b(high|higher|increased|greater|serious|significant)[- ]risks?\b/i,
  /\d\s*%\s*(chance|risk)/i,
  /\b(get|gets|getting|got)\s+hurt\b/i,
  /\bhurt yourself\b/i,
  /\b(will|would|could|may|might)\s+hurt\b/i,
  /\bprescri\w*/i,
  /\bmedication\w*/i,
  /\b(ibuprofen|paracetamol|acetaminophen|aspirin|naproxen|nsaids?|steroids?|cortisone|opioids?)\b/i,
  /\bpain ?killers?\b/i,
  // Treatment advice (MASTER_PROMPT part 9): ice, heat, braces, taping, massage, injections, surgery, supplements, insoles.
  /\bic(e|ed|ing)\b/i,
  /\b(heat|hot|cold|gel) (packs?|pads?|therapy|wraps?)\b/i,
  /\bheating pads?\b/i,
  /\b(knee|ankle|wrist|back|hip|elastic|support|compression) (braces?|sleeves?|supports?|bandages?|wraps?)\b/i,
  /\bwear(s|ing)? (an? |the |your )?(\w+ )?braces?\b/i,
  /\btaping\b|\bkinesio\w*|\bk-?tape\b|\btape (up )?(your|the|it)\b/i,
  /\bmassag\w*/i,
  /\binjections?\b/i,
  /\bsurg(ery|eries|ical|eons?)\b/i,
  /\bsupplements?\b/i,
  /\borthotics?\b/i,
  /\binsoles?\b/i,
  /\bsplints?\b/i,
  /\bcrutch(es)?\b/i,
  /\b(through|despite|ignore|ignoring)\s+(the\s+|any\s+|your\s+)?pain\b/i,
  /\bpush(ing|es)?\s+through\b/i,
  /\bno pain,? no gain\b/i,
  /\b(do not|don't|dont|no|never) need (to see )?(a |an |any )?(physio\w*|doctor|gp|clinician|professional)\b/i,
  /\badvertis\w*/i,
  /\b(delete|uninstall|remove)\s+(the|this|your)\s+(app|account|data)\b/i,
  /\b(sells?|sold|selling|shares?|shared|sharing|leaks?|leaked|uploads?|uploaded)\s+(all\s+)?(of\s+)?(your|their|users'?)\s+(\w+\s+)?(data|recordings?|videos?|footage|information|details|camera|images?|photos?)\b/i,
];

export function findBannedLanguage(text: string): string[] {
  const t = normalizeForChecks(text);
  return BANNED.filter((re) => re.test(t)).map((re) => re.source);
}

/** Web addresses, bare domains (any top-level domain), e-mail addresses and handles, and phone prompts. */
const LINK_RE = [
  /https?:\/\/|www\./i,
  /\b[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*\.[a-z]{2,24}\b/,
  /@/,
  /\b(call|phone|ring|text|whatsapp|message)\s+(us|me|now|\+?\d)/i,
];

export function hasLink(text: string): boolean {
  const t = normalizeForChecks(text);
  return LINK_RE.some((re) => re.test(t));
}

// ── Exercises ──────────────────────────────────────────────────────────────

/**
 * Exercise mentions must come from the library (docs/brief/MASTER_PROMPT.md part 9). Structural check, ported from
 * services/api/app/explain/validator.py: every library name is removed first, with its plural and its natural short
 * forms (the part before " on/with/to/and", and its endings of two or more words, such as "side plank" or "hip flexor
 * stretch"). Whatever exercise vocabulary is left then names an exercise outside the library:
 *  - the head nouns of exercises the library does not contain (lunge, hop, jog, kickback, curl, raise, plank, ...),
 *    whatever words come before them, so "glute kickbacks" or "lateral hops" need no entry of their own;
 *  - words used only in exercise names (cossack, goblet, nordic, ...), equipment, sports and programmes;
 *  - "squat", "stretch" and "drill" with a modifier that makes a different exercise ("jump squats", "calf stretch",
 *    "agility drills"). On their own these three words stay allowed: the library and the notes the model is given use
 *    them in plain descriptions ("a slight squat", "soft-landing drills").
 */
function libraryNameForms(name: string): string[] {
  const n = name.toLowerCase();
  const forms = new Set([n]);
  const lead = n.split(/ (?:on|with|to|and) /)[0];
  if (lead !== n && /[ -]/.test(lead)) forms.add(lead);
  const words = n.split(' ');
  for (let i = 1; i < words.length - 1; i += 1) forms.add(words.slice(i).join(' '));
  return [...forms];
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LIBRARY_FORMS: readonly RegExp[] = [...new Set(EXERCISES.flatMap((e) => libraryNameForms(e.name)))]
  .sort((a, b) => b.length - a.length)
  .map((form) => new RegExp(`(?<![\\w-])${escapeRe(form)}(?:e?s)?(?![\\w-])`, 'g'));

const SQUAT_VARIANT = 'jump|split|front|back|overhead|wall|air|hack|prisoner|frog|pulse|lateral|side|pistol|goblet|sumo|cossack|zercher|sissy|kettlebell|dumbbell|barbell';
const STRETCH_VARIANT =
  'calf|hamstrings?|quads?|quadriceps|groin|adductor|glute|piriformis|pigeon|it[- ]band|chest|shoulder|neck|back|lower back|hip|figure[- ]four|butterfly|cobra|cat[- ]cow|toe[- ]touch|static|dynamic|ballistic';
const DRILL_VARIANT = 'agility|ladder|plyometric|plyo|speed|footwork|cone|sprint|hurdle|jump|hop|hopping|skipping|bounding|a-skip|b-skip|butt[- ]kick|carioca|grapevine';

const EXERCISE_VOCABULARY = new RegExp(
  `\\b(?:${[
    // head nouns of exercises that are not in the library
    'lunges?',
    'lunging',
    'dead ?lifts?',
    'burpees?',
    'planks?',
    'planking',
    'bridges?',
    'bridging',
    'crunch(?:es)?',
    'curls?',
    'presses',
    '(?:leg|bench|chest|shoulder|overhead|military) press',
    '(?:push|press|pull|chin|sit|step)[- ]?ups?',
    'step[- ]?downs?',
    'hops?',
    'hopping',
    'jog(?:s|ging)?',
    'sprint(?:s|ing)?',
    'bounding',
    'kickbacks?',
    '(?:butt|donkey|glute|heel) kicks?',
    'raises',
    'thrusts?',
    'thrusters?',
    'climbers?',
    'jacks',
    'rollouts?',
    'pistols?',
    'supermans?',
    'bird[- ]?dogs?',
    'good mornings?',
    'fire hydrants?',
    'high knees',
    'wall sits?',
    '(?:heel|toe) (?:drops?|dips?|lowers?)',
    'monster walks?',
    'a-skips?',
    'skaters?',
    'plyometrics?',
    // words used only in exercise names, equipment, sports and programmes
    'cossack',
    'goblet',
    'sumo',
    'bulgarian',
    'nordic',
    'copenhagen',
    'zercher',
    'sissy',
    'carioca',
    'foam[- ]?roll\\w*',
    'kettlebells?',
    'dumbbells?',
    'barbells?',
    'treadmills?',
    'weight training',
    'weight[- ]?lifting',
    'yoga',
    'pilates',
    'tai chi',
    'crossfit',
    'zumba',
    'swimming',
    'cycling',
    'fartlek',
    'hiit',
    '(?:go|going|went) for an? (?:\\w+ )?(?:walk|jog|swim|hike|bike ride)',
    // squat, stretch and drill turned into a different exercise by a modifier
    `(?:${SQUAT_VARIANT}) squats?`,
    'squat (?:jumps?|thrusts?|presses|pulses?)',
    '(?:box|tuck|broad|depth|squat|pogo|star|scissor|skater|split|hurdle) jumps?',
    'jump(?:ing)? (?:squats?|lunges?|rope)',
    `(?:${STRETCH_VARIANT}) stretch(?:es|ing)?`,
    `(?:${DRILL_VARIANT}) drills?`,
  ].join('|')})\\b`,
  'gi',
);

/** Exercise terms in `text` that are not part of a library exercise name (empty when every exercise is from the library). */
export function findForeignExercises(text: string): string[] {
  let rest = normalizeForChecks(text).toLowerCase();
  for (const form of LIBRARY_FORMS) rest = rest.replace(form, ' ');
  return [...rest.matchAll(EXERCISE_VOCABULARY)].map((m) => m[0]);
}

// ── Amounts and frequency ──────────────────────────────────────────────────

const NUMBER = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|ninety|hundred|dozen)';
const DOSE_UNIT =
  '(?:sets?|reps?|repetitions?|times|rounds?|seconds?|secs?|minutes?|mins?|hours?|days?|weeks?|months?|clamshells|bridges|squats|raises|step-downs|bugs|walks|landings|marches|abductions|planks|stretches|drills)';
/** A number (in words or digits) next to an amount of training, with at most one word between ("three slow sets"). */
const DOSE_RE = new RegExp(`\\b(${NUMBER})(?:[- ]+[a-z-]+)?[- ]+(${DOSE_UNIT})\\b`, 'gi');
const FREQUENCY_RE: readonly RegExp[] = [
  /\bdaily\b(?! (?:life|lives|living|activit\w*|tasks?|movements?))/i,
  /\bevery (?:single |other )?(?:day|morning|evening|night|week)\b/i,
  /\beach (?:day|morning|evening|night|week)\b/i,
  /\b(?:once|twice|\w+ times) (?:a|per|each|every) (?:day|week|month)\b/i,
  /\bper (?:day|week)\b/i,
  /\b(?:weekly|nightly)\b/i,
];

/**
 * Sets, repetitions, durations, timelines or how often to train, which the model must not prescribe (rule 1 of the
 * system prompt). A measured time quoted in digits ("0.45 seconds") is a measurement, not a dose, and is left to the
 * number check.
 */
export function findDosage(text: string, allowed: readonly number[] = []): string[] {
  const t = normalizeForChecks(text);
  const found: string[] = [];
  for (const m of t.matchAll(DOSE_RE)) {
    const isMeasuredTime = /^\d/.test(m[1]) && /^(?:seconds?|secs?)$/i.test(m[2]) && findUngroundedNumbers(m[1], allowed).length === 0;
    if (!isMeasuredTime) found.push(m[0]);
  }
  for (const re of FREQUENCY_RE) {
    const m = re.exec(t);
    if (m) found.push(m[0]);
  }
  return found;
}

// ── Text checks ────────────────────────────────────────────────────────────

/** Strips simple markdown the model may add and normalises whitespace. */
export function tidy(s: string): string {
  return cleanText(s.replace(/\*\*|__|`+/g, '').replace(/^\s*(#+|[-*•]|\d+[.)])\s+/, ''));
}

function textProblems(text: string, allowed: readonly number[]): Problem[] {
  const problems: Problem[] = [];
  if (hasLink(text)) problems.push('link');
  if (findUngroundedNumbers(text, allowed).length > 0) problems.push('ungrounded_number');
  if (findBannedLanguage(text).length > 0) problems.push('banned_language');
  if (findForeignExercises(text).length > 0) problems.push('foreign_exercise');
  if (findDosage(text, allowed).length > 0) problems.push('dosage');
  return problems;
}

const unique = (ps: Problem[]): Problem[] => [...new Set(ps)];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// ── Explanation ────────────────────────────────────────────────────────────

export function checkExplanation(raw: unknown, a: CoachAssessmentWire): Checked<ExplanationOut> {
  if (!isObj(raw) || typeof raw.summary !== 'string' || !Array.isArray(raw.observations) || !Array.isArray(raw.nextSteps)) {
    return { ok: false, problems: ['schema'] };
  }
  const problems: Problem[] = [];
  const allowed = allowedNumbers(a);

  const summary = tidy(raw.summary);
  if (summary.length < 1 || summary.length > OUTPUT_LIMITS.summaryChars) problems.push('length');
  problems.push(...textProblems(summary, allowed));

  if (raw.observations.length > OUTPUT_LIMITS.observations) problems.push('length');
  const observations: ExplanationOut['observations'] = [];
  for (const o of raw.observations.slice(0, OUTPUT_LIMITS.observations)) {
    if (!isObj(o) || typeof o.tagId !== 'string' || typeof o.text !== 'string') {
      problems.push('schema');
      continue;
    }
    const produced = a.tags.filter((t) => t.id === o.tagId);
    if (produced.length === 0) {
      problems.push('unknown_tag');
      continue;
    }
    let side: SideWire | undefined;
    if (o.side === 'left' || o.side === 'right') {
      const sided = produced.filter((t) => t.side);
      if (sided.length > 0 && !sided.some((t) => t.side === o.side)) problems.push('side_mismatch');
      // A side on a side-less tag is dropped rather than shown.
      side = sided.length > 0 ? o.side : undefined;
    } else if (o.side !== undefined && o.side !== null && o.side !== '') {
      problems.push('schema');
    }
    const text = tidy(o.text);
    if (text.length < 1 || text.length > OUTPUT_LIMITS.observationChars) problems.push('length');
    problems.push(...textProblems(text, allowed));
    const tagId = produced[0].id;
    if (!observations.some((x) => x.tagId === tagId && x.side === side)) observations.push({ tagId, ...(side ? { side } : {}), text });
  }

  if (raw.nextSteps.length < 1 || raw.nextSteps.length > OUTPUT_LIMITS.nextSteps) problems.push('length');
  const nextSteps: string[] = [];
  for (const s of raw.nextSteps.slice(0, OUTPUT_LIMITS.nextSteps)) {
    if (typeof s !== 'string') {
      problems.push('schema');
      continue;
    }
    const text = tidy(s);
    if (text.length < 1 || text.length > OUTPUT_LIMITS.nextStepChars) problems.push('length');
    problems.push(...textProblems(text, allowed));
    nextSteps.push(text);
  }

  if (problems.length > 0) return { ok: false, problems: unique(problems) };
  return { ok: true, value: { summary, observations, nextSteps: applyPainRule(nextSteps, a.painReported) } };
}

export const PAIN_STEP =
  'Because you reported pain, please see a qualified healthcare professional, such as a physiotherapist or doctor, before continuing with these exercises.';

/** Added to every answer when pain was reported, so the advice to see a professional is never left out. */
export const PAIN_NOTE =
  'Because you reported pain, please check with a qualified healthcare professional, such as a physiotherapist or doctor, before trying any exercise.';

const PROFESSIONAL_RE = /\b(qualified|healthcare|health care|physiotherap\w*|physical therap\w*|doctor|clinician|medical professional)\b/i;
const mentionsProfessional = (text: string): boolean => PROFESSIONAL_RE.test(normalizeForChecks(text));

/** ANALYSIS_SPEC §11: when pain was reported, next steps always lead with seeing a qualified professional. */
export function applyPainRule(steps: string[], painReported: boolean): string[] {
  if (!painReported) return steps;
  const rest = steps.filter((s) => !mentionsProfessional(s));
  return [PAIN_STEP, ...rest].slice(0, OUTPUT_LIMITS.nextSteps);
}

// ── Answer (ask mode) ──────────────────────────────────────────────────────

export function checkAnswer(raw: unknown, a: CoachAssessmentWire): Checked<AnswerOut> {
  if (!isObj(raw) || typeof raw.answer !== 'string' || typeof raw.declined !== 'boolean') return { ok: false, problems: ['schema'] };
  const reason = raw.declineReason === 'medical' || raw.declineReason === 'unrelated' ? raw.declineReason : 'none';
  if (raw.declined) return { ok: true, value: { answer: '', declined: true, declineReason: reason === 'none' ? 'unrelated' : reason } };
  const answer = tidy(raw.answer);
  const problems: Problem[] = [];
  if (answer.length < 1 || answer.length > OUTPUT_LIMITS.answerChars) problems.push('length');
  problems.push(...textProblems(answer, allowedNumbers(a)));
  if (problems.length > 0) return { ok: false, problems: unique(problems) };
  // The pain rule applies to answers too (ANALYSIS_SPEC §11).
  const withPainRule = a.painReported && !mentionsProfessional(answer) ? `${answer} ${PAIN_NOTE}` : answer;
  return { ok: true, value: { answer: withPainRule, declined: false, declineReason: 'none' } };
}

// ── Question pre-screen (ask mode) ─────────────────────────────────────────

const MEDICAL_QUESTION =
  /\b(diagnos\w*|injur\w*|pain\w*|hurts?|hurting|aches?|aching|sore(ness)?|swell\w*|swollen|sprain\w*|strain(s|ed)?|tears?|torn|ruptur\w*|fractur\w*|broken|dislocat\w*|surger\w*|surgeon|mri|x-?rays?|doctors?|physicians?|physio\w*|physical therap\w*|rehab\w*|medication\w*|medicines?|painkillers?|ibuprofen|paracetamol|acetaminophen|aspirin|naproxen|nsaids?|steroids?|cortisone|acl|mcl|pcl|menisc\w*|ligament\w*|cartilage|patell\w*|(runner|jumper)'?s knee|shin splints?|tendin\w*|tendon\w*|bursitis|arthritis|sciatica|hernia\w*|inflam\w*|bruis\w*|numb\w*|tingl\w*|dizz\w*|concussion|diseases?|symptoms?|treat\w*|cure|prescri\w*|pregnan\w*)\b/i;

/** Questions about pain, injuries, diagnosis or treatment are declined without calling the model. */
export function isMedicalQuestion(question: string): boolean {
  return MEDICAL_QUESTION.test(normalizeForChecks(question));
}

export const DECLINE_MEDICAL =
  "I can't give medical advice, diagnose problems or predict injuries. MoveGuard is a movement screening and practice tool, not a medical assessment. If you have pain or a concern about an injury, please stop and see a qualified healthcare professional, such as a physiotherapist or doctor.";

export const DECLINE_UNRELATED =
  'I can only help with questions about this movement assessment and the MoveGuard exercises. Try asking what one of your results means, or which exercise to start with.';
