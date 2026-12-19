import type { ModelMeta, VariationId } from './types';

/** All variation ids in display order (01 to 08, DESIGN_SYSTEM §2.6). */
export const VARIATION_IDS: readonly VariationId[] = [
  'jump-landing',
  'squat',
  'running',
  'knee-alignment',
  'symmetry',
  'fatigue-drift',
  'coaching',
  'passport',
];

/**
 * Per-model framing and physics hints. Heights and widths (on-screen width at the default yaw,
 * overlays included) are measured from the generated geometry and rounded up slightly: the anatomy
 * models by `anatomy/assembly/assembly.test.ts`, the figures (running, fatigue-drift, coaching: the
 * whole animation loop) and the passport by `figures/figures.test.ts`.
 */
export const MODEL_META: Record<VariationId, ModelMeta> = {
  'jump-landing': {
    id: 'jump-landing',
    height: 2.05,
    width: 0.7,
    inertia: 1.15,
    defaultYaw: 1.0,
    label: 'Lower limb skeleton in a landing posture',
  },
  squat: {
    id: 'squat',
    height: 1.65,
    width: 1.6,
    inertia: 1.45,
    defaultYaw: 1.2,
    label: 'Pelvis and legs skeleton in a deep squat',
  },
  running: {
    id: 'running',
    height: 1.85,
    width: 1.1,
    inertia: 1.2,
    defaultYaw: 1.0,
    label: 'Anatomical mannequin on an in-place running loop',
  },
  'knee-alignment': {
    id: 'knee-alignment',
    height: 2.15,
    width: 1.2,
    inertia: 1,
    defaultYaw: -0.3,
    label: 'Anatomical knee joint seen from the front, with the knee-in angle marked',
  },
  symmetry: {
    id: 'symmetry',
    height: 2.15,
    width: 1.1,
    inertia: 1.35,
    defaultYaw: 0.2,
    label: 'Pelvis and legs skeleton standing',
  },
  'fatigue-drift': {
    id: 'fatigue-drift',
    height: 1.75,
    width: 0.9,
    inertia: 1.3,
    defaultYaw: 0.3,
    label: 'Anatomical mannequin at the bottom of five squat repetitions',
  },
  coaching: {
    id: 'coaching',
    height: 1.9,
    width: 0.72,
    inertia: 1.2,
    defaultYaw: 0.45,
    label: 'Anatomical mannequin squatting with coaching cues',
  },
  passport: {
    id: 'passport',
    height: 1.65,
    width: 1.0,
    inertia: 0.7,
    defaultYaw: -0.42,
    label: 'Risk Passport booklet, slightly open',
  },
};

/**
 * Framing of the hero's default object, the knee joint specimen (`KneeJoint` with the default
 * 'specimen' variant; it is not a variation, so `id` names the closest one). Its default yaw turns
 * the lateral side, where the flexion goniometer sits, toward the camera.
 */
export const KNEE_SPECIMEN_META: ModelMeta = {
  id: 'knee-alignment',
  height: 2.15,
  width: 1.4,
  inertia: 1,
  defaultYaw: 0.6,
  label: 'Anatomical knee joint specimen',
};
