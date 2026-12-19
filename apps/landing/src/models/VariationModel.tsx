import { useSyncExternalStore, type ComponentType } from 'react';
import { JumpLandingModel, SquatModel, SymmetryModel } from './anatomy/assembly/AssemblyModels';
import { JUMP_LANDING_DEF } from './anatomy/assembly/limbRig';
import { SQUAT_DEF, SYMMETRY_DEF } from './anatomy/assembly/pelvisRig';
import { KneeJoint } from './anatomy/knee/KneeJoint';
import { KNEE_ALIGNMENT_DEF, KNEE_SPECIMEN_DEF } from './anatomy/knee/kneeRig';
import { partQuality, partsFor, type RigDef } from './anatomy/rig/rig';
import { CoachingModel } from './figures/CoachingModel';
import { FatigueDriftModel } from './figures/FatigueDriftModel';
import { getFigureGeometry } from './figures/geometry';
import { RunningModel } from './figures/RunningModel';
import { getPlacement, type FigureId } from './figures/specs';
import { getCachedGeometry, loadMeshGeometry, preloadMeshes, subscribeMeshCache } from './mesh/geometryCache';
import { PassportObject } from './passport/PassportObject';
import { getPassportTextures } from './passport/textures';
import { PlaceholderModel } from './PlaceholderModel';
import type { ModelQuality, VariationId, VariationModelProps } from './types';

type ModelComponent = ComponentType<Omit<VariationModelProps, 'id'>>;

function KneeAlignmentModel(props: Omit<VariationModelProps, 'id'>) {
  return <KneeJoint {...props} variant="alignment" />;
}

/**
 * Variation id -> model component. Anatomy assemblies (jump-landing, squat, knee-alignment, symmetry)
 * and the figures module (running, fatigue-drift, coaching: the rig-driven mannequin; passport).
 * An id missing here would render the neutral placeholder.
 */
const MODELS: Partial<Record<VariationId, ModelComponent>> = {
  'jump-landing': JumpLandingModel,
  squat: SquatModel,
  running: RunningModel,
  'knee-alignment': KneeAlignmentModel,
  symmetry: SymmetryModel,
  'fatigue-drift': FatigueDriftModel,
  coaching: CoachingModel,
  passport: PassportObject,
};

const FIGURE_IDS: readonly FigureId[] = ['running', 'fatigue-drift', 'coaching'];

/** Rig definitions behind each anatomy variation (for preloading). */
const RIGS: Partial<Record<VariationId, RigDef<unknown>>> = {
  'jump-landing': JUMP_LANDING_DEF as RigDef<unknown>,
  squat: SQUAT_DEF as RigDef<unknown>,
  'knee-alignment': KNEE_ALIGNMENT_DEF as RigDef<unknown>,
  symmetry: SYMMETRY_DEF as RigDef<unknown>,
};

/**
 * Renders the 3D object of a variation. The local origin is the hang point; the model hangs along -y.
 * Render it twice (anatomy + analysis) with complementary clipping planes for the hero wipe:
 * geometry is shared, only materials differ.
 */
export function VariationModel(props: VariationModelProps) {
  const { id, ...rest } = props;
  const Model = MODELS[id];
  if (Model) return <Model {...rest} />;
  return <PlaceholderModel {...props} />;
}

/** Rig definition behind an anatomy variation (undefined for placeholder ids). */
export function getVariationRig(id: VariationId): RigDef<unknown> | undefined {
  return RIGS[id];
}

/** Start generating a variation's meshes ahead of time (resolves when cached). */
export function preloadVariation(id: VariationId, quality: ModelQuality = 'high'): Promise<void> {
  if ((FIGURE_IDS as readonly VariationId[]).includes(id)) {
    // Figure meshes are lathes built synchronously on first use: warm them (and the hang placement).
    getFigureGeometry(quality);
    getPlacement(id as FigureId);
    return Promise.resolve();
  }
  if (id === 'passport') {
    getPassportTextures(quality);
    return Promise.resolve();
  }
  const def = RIGS[id];
  if (!def) return Promise.resolve();
  return Promise.all(partsFor(def, quality).map((p) => loadMeshGeometry(p.job, partQuality(p, quality)))).then(() => undefined);
}

/**
 * True when a variation's model can draw at once at `quality`: every mesh it renders is cached. The
 * figures and the passport build synchronously on first use, so they are always ready.
 */
export function isVariationReady(id: VariationId, quality: ModelQuality = 'high'): boolean {
  const def = RIGS[id];
  if (!def) return true;
  return partsFor(def, quality).every((p) => getCachedGeometry(p.job, partQuality(p, quality)) !== undefined);
}

/** `isVariationReady`, re-rendering when it changes (a mesh finished). */
export function useVariationReady(id: VariationId, quality: ModelQuality = 'high'): boolean {
  const ready = () => isVariationReady(id, quality);
  return useSyncExternalStore(subscribeMeshCache, ready, ready);
}

/** Preload the hero's default knee specimen. */
export function preloadKneeSpecimen(quality: ModelQuality = 'high'): Promise<void> {
  return preloadMeshes(KNEE_SPECIMEN_DEF.parts.map((p) => p.job), quality);
}
