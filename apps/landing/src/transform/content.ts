/**
 * Copy for the transformation section. Stage 1 and 4 headlines and supporting text are fixed by the
 * product brief (Part 4). Card contents are illustrative and labelled as examples on screen.
 */
import type { StageIndex } from './scene/stages';

export interface StageCopy {
  index: StageIndex;
  eyebrow: string;
  heading: string;
  body: string;
}

export const SECTION_EYEBROW = 'Movement analysis';
export const SECTION_TITLE = 'How MoveGuard turns camera input into movement insight';

export const STAGE_COPY: readonly StageCopy[] = [
  {
    index: 0,
    eyebrow: '01 · The camera',
    heading: 'Everything starts with movement.',
    body: 'MoveGuard uses your camera to understand how your body moves.',
  },
  {
    index: 1,
    eyebrow: '02 · Inside the device',
    heading: 'A camera, taken apart.',
    body: 'A lens focuses light onto the image sensor and the processing module turns those pixels into data. MoveGuard works with the phone or laptop camera you already have.',
  },
  {
    index: 2,
    eyebrow: '03 · Movement intelligence',
    heading: 'Movement becomes structured data.',
    body: 'A pose model finds 33 body landmarks in every frame. MoveGuard measures angles and alignment from them, places the pattern in a risk category with a stated confidence and explains it in plain language.',
  },
  {
    index: 3,
    eyebrow: '04 · Connected experience',
    heading: 'From movement to meaningful insight.',
    body: 'Understand your movement patterns, build better habits and track your progress through one connected experience.',
  },
];

export const PIPELINE_STEPS: readonly string[] = [
  'Camera input',
  'Human pose tracking',
  '33 landmarks',
  'Movement features',
  'Risk model',
  'Explanation',
];

export type LabelId =
  | 'lens'
  | 'assembly'
  | 'sensor'
  | 'processing'
  | 'casing'
  | 'electronics'
  | 'landmarks'
  | 'kneeL'
  | 'kneeR'
  | 'measures';

export interface LabelCopy {
  id: LabelId;
  text: string;
  /** Abbreviation for narrow screens. */
  short: string;
  /** Optional mono sub-line. */
  detail?: string;
}

export const LABELS: Record<LabelId, LabelCopy> = {
  lens: { id: 'lens', text: 'Camera lens', short: 'Lens', detail: '4 glass elements' },
  assembly: { id: 'assembly', text: 'Lens assembly', short: 'Lens assy.', detail: 'Barrel and focus motor' },
  sensor: { id: 'sensor', text: 'Image sensor', short: 'Sensor', detail: 'Pixel grid' },
  processing: { id: 'processing', text: 'Processing module', short: 'Processor', detail: 'On the logic board' },
  casing: { id: 'casing', text: 'Outer casing', short: 'Casing', detail: 'Aluminium frame' },
  electronics: { id: 'electronics', text: 'Supporting electronics', short: 'Electronics', detail: 'Flex cables, connectors' },
  landmarks: { id: 'landmarks', text: '33 landmarks', short: '33 landmarks', detail: 'Pose skeleton' },
  kneeL: { id: 'kneeL', text: 'L knee', short: 'L knee' },
  kneeR: { id: 'kneeR', text: 'R knee', short: 'R knee' },
  /** Stage 4: the measurement stays readable in the final composition. */
  measures: { id: 'measures', text: 'Knee flexion', short: 'Knee flexion', detail: 'R knee drifts inward · example' },
};

/** Short note that the numbers in the scene are illustrative, never a live measurement. */
export const EXAMPLE_NOTE = 'Example values';

/** Visible caption on the 3D view from stage 3 on, where the example numbers and cards appear. */
export const EXAMPLE_CAPTION = 'Illustration with example values, not a live analysis';

export const CANVAS_DESCRIPTION =
  'Animated 3D illustration. A smartphone turns to show its camera, then separates into its outer casing, back glass, lens elements, lens assembly, image sensor, processing module, battery, display and flex cables. Light passes through the lens onto the sensor, whose pixels become the 33 points of a human pose skeleton in a squat. Knee angles, a risk category card and a plain-language explanation appear. Finally the parts settle into a MoveGuard overview: the skeleton on the phone screen, a risk assessment card, an exercise recommendation with a looping demonstration figure, a progress chart and a Risk Passport preview. All values shown are examples.';

/** Card texts drawn into the 3D cards. Every card is marked as an example. */
export const CARD_COPY = {
  risk: {
    eyebrow: 'Risk assessment',
    title: 'Squat · right knee',
    classes: ['Low', 'Moderate', 'Elevated'] as const,
    active: 1,
    confidence: 'Confidence: Medium',
    note: 'Example only, not a live result',
  },
  explanation: {
    eyebrow: 'Explanation',
    lines: [
      'Your right knee moved inward',
      'at the bottom of the squat.',
      'This often improves with hip',
      'strength and practice.',
    ],
    note: 'Example only, not a live result',
  },
  exercise: {
    eyebrow: 'Recommended exercise',
    title: 'Box squat',
    dosage: '2 sets × 8 reps',
    detail: 'Squat back to lightly touch',
    detail2: 'a chair, then stand up tall.',
    note: 'Example plan',
  },
  progress: {
    eyebrow: 'Progress',
    title: 'Knee alignment',
    note: 'Example data',
  },
  passport: {
    eyebrow: 'Risk Passport',
    title: 'Movement summary',
    rows: [
      ['Squat', 'Moderate'],
      ['Jump landing', 'Low'],
      ['Running', 'Low'],
    ] as const,
    note: 'Example preview',
  },
} as const;
