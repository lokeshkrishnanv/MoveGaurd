import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { LANDMARK as L, RIG_CLIP_TIMING } from '@moveguard/core';
import { createPoseSource, type BodyPoints } from './body';
import { FigureHanger, LineFigure, setOverlayOpacity, useAnimationClock, useFigureSet, type FigureModelProps } from './FigureBase';
import { FIGURE_POSE_PRIORITY, Mannequin } from './Mannequin';
import { overlayMaterial, useExtraMaterials } from './materials';
import { FIGURE_SPECS, RUN_PERIOD, RUN_SPEED, RUN_STATIC_T, getPlacement, pinToCrown, sampleFigure } from './specs';

/** Clip seconds between motion-trail poses, and how many per quality. */
export const TRAIL_STEP = 0.045;
export function trailLength(quality: 'high' | 'low'): number {
  return quality === 'high' ? 4 : 2;
}
const TRAIL_OPACITY = [0.26, 0.17, 0.11, 0.065];
/** Limbs only: the trail shows the sweep of arms and legs, not the trunk. */
const TRAIL_LINES: readonly (readonly [number, number])[] = [
  [L.LEFT_SHOULDER, L.LEFT_ELBOW], [L.LEFT_ELBOW, L.LEFT_WRIST], [L.RIGHT_SHOULDER, L.RIGHT_ELBOW], [L.RIGHT_ELBOW, L.RIGHT_WRIST],
  [L.LEFT_HIP, L.LEFT_KNEE], [L.LEFT_KNEE, L.LEFT_ANKLE], [L.LEFT_ANKLE, L.LEFT_FOOT_INDEX],
  [L.RIGHT_HIP, L.RIGHT_KNEE], [L.RIGHT_KNEE, L.RIGHT_ANKLE], [L.RIGHT_ANKLE, L.RIGHT_FOOT_INDEX],
];
/** Foot-strike ring lifetime (clip seconds) and radius range (m). */
const RING_LIFE = 0.32;
const RING_R0 = 0.03;
const RING_R1 = 0.16;
const RING_GEOMETRY = new THREE.TorusGeometry(1, 0.022, 6, 56);

const SIDES = [
  { heel: L.LEFT_HEEL, toe: L.LEFT_FOOT_INDEX, phase0: 0 },
  { heel: L.RIGHT_HEEL, toe: L.RIGHT_FOOT_INDEX, phase0: 0.5 },
] as const;

/** Clip seconds since the last initial contact of a foot at clip time t. */
export function sinceStrike(t: number, phase0: number): number {
  const u = t / RUN_PERIOD - phase0 - RIG_CLIP_TIMING.running.strikePhase;
  return (u - Math.floor(u)) * RUN_PERIOD;
}

function soleOf(p: BodyPoints, heel: number, toe: number, scale: number, out: THREE.Vector3): THREE.Vector3 {
  out.addVectors(p[heel], p[toe]).multiplyScalar(0.5);
  out.y = Math.min(p[heel].y, p[toe].y) - 0.012 * scale;
  return out;
}

/**
 * 03 Running: the mannequin mid-stride on an in-place gait loop (`sampleClip('running')`, cadence 170,
 * played in slow motion). Analysis mode adds a short motion trail of previous poses and foot-strike
 * rings that bloom where each foot lands.
 */
export function RunningModel(props: FigureModelProps) {
  const { mode, quality = 'high', reducedMotion = false, appear = 1 } = props;
  const { set, root } = useFigureSet(props);
  const analysis = mode === 'analysis';
  const spec = FIGURE_SPECS.running;
  const placement = getPlacement('running');
  const source = useMemo(createPoseSource, []);
  const trailCount = analysis ? trailLength(quality) : 0;
  const trail = useMemo(() => Array.from({ length: 4 }, createPoseSource), []);
  const strikePose = useMemo(createPoseSource, []);
  const strikeAt = useRef<[number, number]>([NaN, NaN]);
  const ringPos = useMemo(() => [new THREE.Vector3(), new THREE.Vector3()], []);
  const rings = useRef<(THREE.Mesh | null)[]>([null, null]);

  const mats = useExtraMaterials(
    set,
    (s) => {
      const trailMats = TRAIL_OPACITY.map((o) => overlayMaterial(s.accent, o));
      const ringMats = [overlayMaterial(s.accent, 0.9, { side: THREE.DoubleSide }), overlayMaterial(s.secondary, 0.9, { side: THREE.DoubleSide })];
      return {
        value: { trail: trailMats, rings: ringMats },
        materials: [...trailMats.map((m) => [m, 'accent'] as const), [ringMats[0], 'accent'] as const, [ringMats[1], 'secondary'] as const],
      };
    },
    [],
  );

  const write = (t: number) => {
    sampleFigure('running', t, source.points);
    pinToCrown(source.points, placement.attach, spec.scale);
    source.version++;
    if (!analysis) return;
    for (let k = 0; k < trailCount; k++) {
      const tr = trail[k];
      sampleFigure('running', t - (k + 1) * TRAIL_STEP, tr.points);
      pinToCrown(tr.points, placement.attach, spec.scale);
      tr.version++;
    }
    SIDES.forEach((side, i) => {
      const since = reducedMotion ? RING_LIFE * 0.45 : sinceStrike(t, side.phase0);
      const strikeT = t - since;
      if (strikeAt.current[i] !== strikeT) {
        strikeAt.current[i] = strikeT;
        sampleFigure('running', reducedMotion ? t : strikeT, strikePose.points);
        pinToCrown(strikePose.points, placement.attach, spec.scale);
        soleOf(strikePose.points, side.heel, side.toe, spec.scale, ringPos[i]);
      }
      const ring = rings.current[i];
      if (!ring) return;
      const u = since / RING_LIFE;
      const visible = reducedMotion ? i === 0 : u < 1;
      ring.visible = visible;
      if (!visible) return;
      const e = 1 - Math.pow(1 - Math.min(1, u), 2);
      ring.position.copy(ringPos[i]);
      ring.scale.setScalar((RING_R0 + (RING_R1 - RING_R0) * e) * spec.scale);
      setOverlayOpacity(set, ring.material as THREE.Material, 0.9 * Math.pow(1 - Math.min(1, u), 1.4));
    });
  };

  const clock = useAnimationClock(!reducedMotion, FIGURE_POSE_PRIORITY, (time) => write(RUN_STATIC_T + time * RUN_SPEED));

  // First frame (and reduced motion) correct before any useFrame runs.
  useLayoutEffect(() => {
    strikeAt.current = [NaN, NaN];
    write(RUN_STATIC_T + (reducedMotion ? 0 : clock.current * RUN_SPEED));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, trailCount, reducedMotion, mats, appear]);

  return (
    <group ref={root} visible={appear > 0}>
      <FigureHanger set={set} attach={placement.attach} scale={spec.scale} />
      <Mannequin set={set} source={source} scale={spec.scale} quality={quality} markers={analysis} />
      {analysis ? (
        <>
          {trail.slice(0, trailCount).map((tr, k) => (
            <LineFigure key={k} source={tr} material={mats.trail[k]} radius={0.003 * spec.scale} dotRadius={0.0058 * spec.scale} pairs={TRAIL_LINES} />
          ))}
          {mats.rings.map((m, i) => (
            <mesh
              key={i}
              ref={(r) => {
                rings.current[i] = r;
              }}
              geometry={RING_GEOMETRY}
              material={m}
              rotation-x={-Math.PI / 2}
              renderOrder={3}
              visible={false}
            />
          ))}
        </>
      ) : null}
    </group>
  );
}
