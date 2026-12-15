import { useEffect, useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { ModelQuality, RenderMode } from '../types';
import { ModelMaterialSet } from './ModelMaterialSet';

export interface UseModelMaterialsOptions {
  mode: RenderMode;
  accent: string;
  secondaryAccent: string;
  clippingPlanes?: THREE.Plane[];
  /** 0..1, default 1. */
  appear?: number;
  /** Default 'high'. */
  quality?: ModelQuality;
}

/**
 * Memoised material set for one model render. A new set is created only when `mode` or `quality`
 * changes (they change shader features); accent colours, clipping planes and `appear` are applied in
 * place (uniform/colour/array updates, no recompilation, no material recreation).
 */
export function useModelMaterials({
  mode,
  accent,
  secondaryAccent,
  clippingPlanes,
  appear = 1,
  quality = 'high',
}: UseModelMaterialsOptions): ModelMaterialSet {
  // accent/secondary are read once at creation; later changes go through setAccent below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const set = useMemo(() => new ModelMaterialSet(mode, quality, accent, secondaryAccent), [mode, quality]);

  useLayoutEffect(() => {
    set.setAccent(accent, secondaryAccent);
  }, [set, accent, secondaryAccent]);

  useLayoutEffect(() => {
    set.setPlanes(clippingPlanes);
  }, [set, clippingPlanes]);

  useLayoutEffect(() => {
    set.setAppear(appear);
  }, [set, appear]);

  useEffect(() => {
    set.revive();
    return () => set.dispose();
  }, [set]);

  return set;
}
