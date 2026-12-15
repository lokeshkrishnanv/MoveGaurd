import { useMemo } from 'react';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { LANDMARK as L } from '@moveguard/core';
import { createMaterialUniforms } from '../materials/patch';
import { createPoseSource, kneeInAngles, translatePoints, type PoseSource } from './body';
import { FigureHanger, LineFigure, useFigureSet, type FigureModelProps } from './FigureBase';
import { textLabel } from './labels';
import { Mannequin } from './Mannequin';
import { derivePatched, mixHex, overlayMaterial, useExtraMaterials } from './materials';
import { FATIGUE_REPS, FIGURE_SPECS, fatigueReps, getPlacement, pinToCrown, sampleFigure } from './specs';

/** Body opacity of each rep (rep 1 solid, later reps fade). */
const GHOST_OPACITY = [1, 0.5, 0.36, 0.25, 0.17];
const KNEE_LINES: readonly (readonly [number, number])[] = [
  [L.LEFT_HIP, L.LEFT_KNEE], [L.LEFT_KNEE, L.LEFT_ANKLE],
  [L.RIGHT_HIP, L.RIGHT_KNEE], [L.RIGHT_KNEE, L.RIGHT_ANKLE],
];
const LABEL_H = 0.04;

export interface FatigueGhost {
  rep: number;
  source: PoseSource;
  /** Mean frontal knee-in angle of the rep (deg), measured on the generated pose. */
  kneeIn: number;
}

/** The ghost poses (floor-aligned, rep 1's crown pinned to the hanger). Deterministic, so cached. */
const ghostCache = new Map<string, FatigueGhost[]>();
export function getFatigueGhosts(quality: 'high' | 'low'): FatigueGhost[] {
  let ghosts = ghostCache.get(quality);
  if (ghosts) return ghosts;
  const spec = FIGURE_SPECS['fatigue-drift'];
  const { attach } = getPlacement('fatigue-drift');
  const all = Array.from({ length: FATIGUE_REPS }, (_, rep) => {
    const source = createPoseSource();
    sampleFigure('fatigue-drift', 0, source.points, rep);
    source.version = 1;
    const k = kneeInAngles(source.points);
    return { rep, source, kneeIn: (k.left + k.right) / 2 };
  });
  const d = pinToCrown(all[0].source.points, attach, spec.scale).clone();
  for (let i = 1; i < all.length; i++) translatePoints(all[i].source.points, d);
  ghosts = fatigueReps(quality).map((rep) => all[rep]);
  ghostCache.set(quality, ghosts);
  return ghosts;
}

/** Text of a rep label (illustrative: the angle is measured on the synthetic pose, not a person). */
export function fatigueLabel(rep: number, kneeIn: number): string {
  return `REP ${rep + 1}  ${Math.round(kneeIn)}°`;
}

/**
 * 06 Fatigue & form drift: five squat-bottom poses (rep 1 to rep 5) from the shared rig with knee-in
 * growing and depth shrinking, layered with increasing translucency. Analysis mode colours them along
 * the golden to orange ramp and labels each rep's knee-in angle in small mono type.
 */
export function FatigueDriftModel(props: FigureModelProps) {
  const { mode, quality = 'high', appear = 1 } = props;
  const { set, root } = useFigureSet(props);
  const analysis = mode === 'analysis';
  const spec = FIGURE_SPECS['fatigue-drift'];
  const s = spec.scale;
  const placement = getPlacement('fatigue-drift');
  const ghosts = getFatigueGhosts(quality);
  const last = FATIGUE_REPS - 1;

  const mats = useExtraMaterials(
    set,
    (ms) => {
      const per = ghosts.map((g, i) => {
        const opacity = GHOST_OPACITY[g.rep];
        const ramp = mixHex(ms.accent, ms.secondary, g.rep / last);
        if (i === 0 && !analysis) return { bone: ms.surfaces.bone, joint: ms.surfaces.cartilage, line: null, own: false, ramp };
        const own = analysis
          ? createMaterialUniforms({ uRimColor: `#${ramp.getHexString()}`, uRimStrength: 0.5, uRimPower: 2.8, uContourStrength: 0.24 })
          : undefined;
        const bone = derivePatched(ms, ms.surfaces.bone, { own, opacity });
        const joint = derivePatched(ms, ms.surfaces.cartilage, { opacity });
        if (analysis) bone.emissive.copy(ramp).multiplyScalar(0.05);
        const line = analysis ? overlayMaterial(ramp, 0.92) : null;
        return { bone, joint, line, own: true, ramp };
      });
      const labels = analysis
        ? ghosts.map((g, i) => {
            const lab = textLabel(fatigueLabel(g.rep, g.kneeIn));
            const m = lab ? overlayMaterial(per[i].ramp, 0.96, { map: lab.texture }) : null;
            return { lab, m };
          })
        : [];
      const leader = analysis ? overlayMaterial('#ece6d8', 0.32) : null;
      const materials: THREE.Material[] = [];
      for (const p of per) {
        if (p.own) materials.push(p.bone, p.joint);
        if (p.line) materials.push(p.line);
      }
      for (const l of labels) if (l.m) materials.push(l.m);
      if (leader) materials.push(leader);
      return {
        value: { per, labels, leader },
        materials: materials.map((m) => [m] as const),
        textures: labels.flatMap((l) => (l.lab ? [l.lab.texture] : [])),
      };
    },
    [analysis, ghosts],
  );

  // Label column beside the knees (the figure's left, screen right at the default yaw).
  const layout = useMemo(() => {
    const p0 = ghosts[0].source.points;
    let maxX = -Infinity;
    for (const g of ghosts) for (const p of g.source.points) maxX = Math.max(maxX, p.x);
    const x = maxX + 0.07 * s;
    const top = p0[L.LEFT_KNEE].y + ((ghosts.length - 1) * LABEL_H * 1.25 * s) / 2;
    return ghosts.map((g, i) => {
      const at = new THREE.Vector3(x, top - i * LABEL_H * 1.25 * s, p0[L.LEFT_KNEE].z);
      const knee = g.source.points[L.LEFT_KNEE];
      const leader = new THREE.Vector3().subVectors(at, knee);
      const len = leader.length();
      const mid = new THREE.Vector3().addVectors(at, knee).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), leader.normalize());
      return { at, mid, q, len };
    });
  }, [ghosts, s]);

  return (
    <group ref={root} visible={appear > 0}>
      <FigureHanger set={set} attach={placement.attach} scale={s} />
      {ghosts.map((g, i) => (
        <Mannequin key={g.rep} set={set} source={g.source} scale={s} quality={quality} markers={analysis && i === 0} bone={mats.per[i].bone} joint={mats.per[i].joint} />
      ))}
      {analysis
        ? ghosts.map((g, i) => {
            const line = mats.per[i].line;
            const lab = mats.labels[i];
            const L0 = layout[i];
            return (
              <group key={`a${g.rep}`}>
                {line ? <LineFigure source={g.source} material={line} radius={0.0034 * s} dotRadius={0.0068 * s} pairs={KNEE_LINES} /> : null}
                {lab?.m && lab.lab ? (
                  <Billboard position={L0.at}>
                    <mesh material={lab.m} scale={[LABEL_H * s * lab.lab.aspect, LABEL_H * s, 1]} position={[(LABEL_H * s * lab.lab.aspect) / 2 + 0.012 * s, 0, 0]} renderOrder={5}>
                      <planeGeometry args={[1, 1]} />
                    </mesh>
                  </Billboard>
                ) : null}
                {mats.leader ? (
                  <mesh material={mats.leader} position={L0.mid} quaternion={L0.q} scale={[0.0012 * s, L0.len, 0.0012 * s]} renderOrder={3}>
                    <cylinderGeometry args={[1, 1, 1, 5, 1]} />
                  </mesh>
                ) : null}
              </group>
            );
          })
        : null}
    </group>
  );
}
