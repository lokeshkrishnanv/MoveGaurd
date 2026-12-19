/**
 * MoveGuard 3D models: contract, variation models, materials and studio lighting.
 * See types.ts for the conventions every model follows (hang point origin, -y, shared geometry).
 */
export type { ModelMeta, ModelQuality, RenderMode, VariationId, VariationModelProps } from './types';
export { KNEE_SPECIMEN_META, MODEL_META, VARIATION_IDS } from './meta';
export { VariationModel, preloadVariation, preloadKneeSpecimen, isVariationReady, useVariationReady } from './VariationModel';
export { KneeJoint, type KneeJointProps } from './anatomy/knee/KneeJoint';
export { PlaceholderModel } from './PlaceholderModel';
export {
  useModelMaterials,
  ModelMaterialSet,
  StudioLighting,
  overlayFade,
  type UseModelMaterialsOptions,
  type StudioLightingProps,
  type SurfaceMaterials,
  type OverlayMaterials,
} from './materials';
