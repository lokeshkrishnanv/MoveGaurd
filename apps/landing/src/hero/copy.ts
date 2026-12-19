/** Hero copy (MASTER_PROMPT 3.2 and 3.4). The A/B statements are fixed by the product brief. */

export const HERO_COPY = {
  eyebrow: 'Camera-based movement screening',
  title: 'Move better. Understand your movement.',
  lead: 'Understand how your body moves, identify potential movement risks and build better movement habits with intelligent, camera-based analysis.',
  primaryCta: 'Explore MoveGuard',
  secondaryCta: 'See how it works',
  /** Id of the scroll-driven explanation section right after the hero. */
  explainerId: 'movement-analysis',
  pushLabel: 'Push the model',
  pushHint: 'Arrow keys nudge it left or right.',
  /** Shown in the empty object zone while the 3D model is still being prepared (slow devices). */
  loadingLabel: 'Loading the 3D model',
  loadingHint: 'The 3D model is still loading.',
  analysisToggle: 'Show analysis view',
  selectorLabel: 'MoveGuard capabilities',
} as const;

export type HeroLayer = 'a' | 'b';

export interface HeroStatement {
  /** Small mono label naming the state. */
  label: string;
  headline: string;
  text: string;
}

export const STATEMENTS: Record<HeroLayer, HeroStatement> = {
  a: {
    label: 'Anatomy view',
    headline: 'Every movement tells a story.',
    text: 'Small changes in the way you move can reveal important information about your movement patterns.',
  },
  b: {
    label: 'Analysis view',
    headline: 'Turn insight into better movement.',
    text: 'Understand your movement, receive personalised guidance and track your progress over time.',
  },
};

/**
 * Figure label beside the object: what the object is and that it is an illustration. The text is the same
 * on both layers (only the colours differ), so wherever the wipe edge crosses it, it still reads correctly.
 */
export function figureLabel(variation: { index: string; figure: string }): { index: string; kind: string; note: string } {
  return { index: `Fig. ${variation.index}`, kind: variation.figure, note: 'Illustration, not a live analysis' };
}

/** Text alternative for the decorative 3D canvas. */
export function illustrationDescription(objectLabel: string): string {
  return `Illustration: ${objectLabel.charAt(0).toLowerCase()}${objectLabel.slice(1)}, hanging from a thin line. The line divides the anatomy view on its left from the analysis view on its right, and moves as the model swings. It is an illustration, not an analysis of you.`;
}
