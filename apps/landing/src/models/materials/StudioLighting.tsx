import { useMemo } from 'react';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import type { RenderMode } from '../types';

export interface StudioLightingProps {
  /**
   * 'anatomy' (default) and 'split' give the balanced studio used when both modes share one scene
   * (the hero); 'analysis' dims the key and strengthens the cool rims for analysis-only scenes.
   */
  mode?: RenderMode | 'split';
  /** Global intensity multiplier (default 1). */
  intensity?: number;
  /** Soft contact shadow under the model (static scenes only; it ignores clipping and dissolve). */
  contactShadow?: boolean;
  /** World y of the contact shadow plane (default -2.25, just below a hanging 2.2 unit model). */
  shadowY?: number;
}

interface Rig {
  hemi: [string, string, number];
  key: [string, number];
  fill: [string, number];
  rim: [string, number];
  rim2: [string, number];
  env: number;
}

const RIGS: Record<'studio' | 'analysis', Rig> = {
  studio: {
    hemi: ['#fff6ea', '#cbbca5', 0.16],
    key: ['#fff0dc', 2.9],
    fill: ['#e4ecff', 0.32],
    rim: ['#ffffff', 1.7],
    rim2: ['#ffe9d2', 0.6],
    env: 0.62,
  },
  analysis: {
    hemi: ['#d9d6ff', '#1a1830', 0.22],
    key: ['#f4f1ff', 1.3],
    fill: ['#c9d4ff', 0.35],
    rim: ['#e9ecff', 2.0],
    rim2: ['#d7ccff', 1.1],
    env: 0.55,
  },
};

/**
 * Key / fill / rim lights plus a procedural studio environment rendered once from Lightformers
 * (no network HDRs). Use one per Canvas; models assume a camera looking down -z.
 */
export function StudioLighting({ mode = 'anatomy', intensity = 1, contactShadow = false, shadowY = -2.25 }: StudioLightingProps) {
  const rig = RIGS[mode === 'analysis' ? 'analysis' : 'studio'];
  const analysis = mode === 'analysis';
  // Memoised so the environment cube is captured once per mode, not on every parent render.
  const formers = useMemo(
    () => (
      <>
        {/* Large overhead softbox, slightly in front: long soft highlights along the shafts. */}
        <Lightformer form="rect" intensity={analysis ? 1.6 : 2.6} color={analysis ? '#e6e4ff' : '#fffaf2'} position={[0, 4, 2.5]} scale={[7, 2.4, 1]} target={[0, 0, 0]} />
        {/* Warm key strip, camera left. */}
        <Lightformer form="rect" intensity={analysis ? 0.8 : 1.6} color={analysis ? '#cfc9ff' : '#ffe6cc'} position={[-4.5, 1.2, 1.5]} scale={[1.6, 6, 1]} target={[0, 0, 0]} />
        {/* Cool fill strip, camera right. */}
        <Lightformer form="rect" intensity={analysis ? 1.1 : 0.9} color={analysis ? '#b9c6ff' : '#e3ebff'} position={[4.5, 0.5, 1]} scale={[1.4, 5, 1]} target={[0, 0, 0]} />
        {/* Back ring for a crisp rim reflection. */}
        <Lightformer form="ring" intensity={analysis ? 2.2 : 1.4} color="#ffffff" position={[2.5, 2.5, -4]} scale={2.2} target={[0, 0, 0]} />
        {/* Faint floor bounce. */}
        <Lightformer form="circle" intensity={analysis ? 0.15 : 0.45} color={analysis ? '#3a3560' : '#efe2cc'} position={[0, -4, 0]} scale={6} target={[0, 0, 0]} />
      </>
    ),
    // intensity is a dependency so the environment is re-applied when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analysis, intensity],
  );
  const k = intensity;
  return (
    <>
      <hemisphereLight args={[rig.hemi[0], rig.hemi[1], rig.hemi[2] * k]} />
      <directionalLight position={[-3.5, 4.5, 4]} color={rig.key[0]} intensity={rig.key[1] * k} />
      <directionalLight position={[4, 0.6, 3]} color={rig.fill[0]} intensity={rig.fill[1] * k} />
      <directionalLight position={[2.5, 3, -4]} color={rig.rim[0]} intensity={rig.rim[1] * k} />
      <directionalLight position={[-3.2, 1, -3.5]} color={rig.rim2[0]} intensity={rig.rim2[1] * k} />
      <Environment resolution={256} frames={1} environmentIntensity={rig.env * k}>
        {formers}
      </Environment>
      {contactShadow ? (
        <ContactShadows position={[0, shadowY, 0]} scale={4} resolution={256} frames={1} blur={2.4} opacity={analysis ? 0.5 : 0.32} far={1.2} color={analysis ? '#000000' : '#3b3226'} />
      ) : null}
    </>
  );
}
