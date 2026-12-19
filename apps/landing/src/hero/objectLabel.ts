/**
 * Which model meta frames the hero object of a variation. Imports the plain meta table directly (not the
 * models index) so the hero's DOM and copy do not pull three.js into the first bundle: the 3D scene and
 * the model components load lazily.
 */
import type { ModelMeta, VariationId } from '../models';
import { MODEL_META } from '../models/meta';

/** Framing of the object a variation shows (04 Knee Alignment: the frontal knee alignment model). */
export function objectMeta(id: VariationId): ModelMeta {
  return MODEL_META[id];
}

/** Human-readable name of the object shown for a variation (for the text alternative). */
export function metaForLabel(id: VariationId): string {
  return objectMeta(id).label;
}
