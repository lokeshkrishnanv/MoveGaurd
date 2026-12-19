/**
 * The eight hero variations (DESIGN_SYSTEM §2.6): ids, labels, accents and copy.
 *
 * Accent values mirror the brand tokens in packages/ui/src/styles/tokens.css. They are kept as hex here
 * because the 3D models take hex colours and anime.js tweens need concrete colour values.
 * - `accent` / `secondary`: base brand colours (markers, measurement lines, State B type on dark).
 * - `ink`: the accessible shade of the accent for text and thin strokes on light surfaces (§2.3).
 *
 * Copy rules: calm and specific, describes what MoveGuard measures for the capability, no statistics and
 * no claim that the illustration analyses the visitor.
 */
import type { VariationId } from '../models';

export interface HeroVariation {
  id: VariationId;
  /** Two-digit index shown in the selector ("01" … "08"). */
  index: string;
  /** Capability name. */
  name: string;
  /** Short headline for the caption. */
  headline: string;
  /** One or two sentences of supporting text. */
  text: string;
  /** What the hanging object is, for the figure label (the same on both layers). */
  figure: string;
  /** Base accent (hex, brand token). */
  accent: string;
  /** Secondary accent (hex, brand token). */
  secondary: string;
  /** Accessible ink of the accent for light surfaces (hex, §2.3). */
  ink: string;
}

export const HERO_VARIATIONS: readonly HeroVariation[] = [
  {
    id: 'jump-landing',
    index: '01',
    name: 'Jump & Landing Analysis',
    headline: 'See how softly you land.',
    text: 'Three landings from a low box, filmed from the front, show how your knees line up at touchdown and how gradually each landing is absorbed.',
    figure: 'Lower-limb skeleton',
    accent: '#ff8129', // --mg-orange
    secondary: '#f7e75c', // --mg-lemon
    ink: '#b04a00', // --mg-ink-orange
  },
  {
    id: 'squat',
    index: '02',
    name: 'Squat Mechanics',
    headline: 'Depth, alignment and control in every repetition.',
    text: 'Body-weight squats are measured for depth, knee alignment and trunk position, and for how consistent your repetitions are.',
    figure: 'Pelvis and leg skeleton',
    accent: '#42bfa9', // --mg-teal
    secondary: '#a5e7c4', // --mg-mint
    ink: '#1b7363', // --mg-ink-teal
  },
  {
    id: 'running',
    index: '03',
    name: 'Running Analysis',
    headline: 'Your stride, measured from the side.',
    text: 'Filmed side-on, for example on a treadmill, running is measured for cadence, overstride, bounce and knee bend at foot strike.',
    figure: 'Skeletal mannequin',
    accent: '#55c5e2', // --mg-sky
    secondary: '#858de4', // --mg-periwinkle
    ink: '#1d6f8a', // --mg-ink-sky
  },
  {
    id: 'knee-alignment',
    index: '04',
    name: 'Knee Alignment',
    headline: 'Where your knee travels as you move.',
    text: 'Seen from the front, the angle between thigh and shin shows whether a knee drifts inward of the hip to ankle line as you land or squat.',
    figure: 'Knee joint, front view',
    accent: '#f62979', // --mg-pink
    secondary: '#f36b83', // --mg-coral
    ink: '#c2185e', // --mg-ink-pink
  },
  {
    id: 'symmetry',
    index: '05',
    name: 'Movement Symmetry',
    headline: 'Left and right, measured separately.',
    text: 'Measurements are taken per side and labelled L and R, so a difference between your legs is shown rather than averaged away.',
    figure: 'Pelvis and leg skeleton',
    accent: '#55c5e2', // --mg-sky (left)
    secondary: '#b88ce7', // --mg-lavender (right)
    ink: '#1d6f8a', // --mg-ink-sky
  },
  {
    id: 'fatigue-drift',
    index: '06',
    name: 'Fatigue & Form Drift',
    headline: 'Notice when your form changes as you tire.',
    text: 'Comparing the first and last third of a set shows whether depth, knee alignment or trunk position change as fatigue builds.',
    figure: 'Skeletal mannequin',
    accent: '#f2b936', // --mg-golden
    secondary: '#ff8129', // --mg-orange
    ink: '#8a5b00', // --mg-ink-amber
  },
  {
    id: 'coaching',
    index: '07',
    name: 'Live Movement Coaching',
    headline: 'Cues you can hear while you move.',
    text: 'Spoken prompts guide your setup, count repetitions and remind you of form, so your eyes can stay off the screen.',
    figure: 'Skeletal mannequin',
    accent: '#f36b83', // --mg-coral
    secondary: '#f2b936', // --mg-golden
    ink: '#b83a55', // --mg-ink-coral
  },
  {
    id: 'passport',
    index: '08',
    name: 'Progress & Risk Passport',
    headline: 'Your results, compared with your own.',
    text: 'Re-test after a few weeks and see measured changes against your own baseline, kept in a passport on your device rather than compared with a population norm.',
    figure: 'Passport model',
    accent: '#858de4', // --mg-periwinkle
    secondary: '#743dc1', // --mg-purple
    ink: '#40349d', // --mg-ink-indigo
  },
];

/**
 * Default variation: Knee Alignment. Its object is the knee joint specimen, the hero object the product
 * brief recommends (MASTER_PROMPT 3.2). It is a tall, narrow form that sits cleanly on the line at rest,
 * leaves the text column clear at every viewport width, and it belongs to the capability it introduces.
 */
export const DEFAULT_VARIATION: VariationId = 'knee-alignment';

export function getVariation(id: VariationId): HeroVariation {
  return HERO_VARIATIONS.find((v) => v.id === id) ?? HERO_VARIATIONS[3]!;
}

export function variationIndex(id: VariationId): number {
  const i = HERO_VARIATIONS.findIndex((v) => v.id === id);
  return i < 0 ? 3 : i;
}
