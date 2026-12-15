import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { LANDMARK as L } from '@moveguard/core';
import { ArcTubeGeometry, UNIT_CYLINDER } from '../anatomy/overlays/primitives';
import { placeChevron } from '../anatomy/overlays/kit';
import { createHeadFrame, createPoseSource, headFrame, kneeInAngles } from './body';
import { FigureHanger, setOverlayOpacity, useAnimationClock, useFigureSet, type FigureModelProps } from './FigureBase';
import { FIGURE_POSE_PRIORITY, Mannequin } from './Mannequin';
import { overlayMaterial, useExtraMaterials } from './materials';
import { COACH_PERIOD, COACH_SPEED, COACH_STATIC_T, COACH_THRESHOLD, FIGURE_SPECS, getPlacement, pinToCrown, sampleFigure } from './specs';

const RING_GEOMETRY = new THREE.TorusGeometry(1, 0.03, 6, 48);
const WAVES = 3;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 0..1 strength of the knee cue for a knee-in angle (deg). */
export function cueStrength(kneeIn: number): number {
  return smooth(COACH_THRESHOLD - 1.5, COACH_THRESHOLD + 2, kneeIn);
}

const _out = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _up = new THREE.Vector3();
const _u = new THREE.Vector3();
const _head = createHeadFrame();

/**
 * 07 Live coaching: the mannequin on a slow squat loop. Analysis mode adds feedback indicators: soft
 * pulsing rings at a knee while its knee-in angle is above the cue threshold, a chevron showing the
 * correction (knee out), and concentric sound-wave arcs at the ear for the coach's voice.
 */
export function CoachingModel(props: FigureModelProps) {
  const { mode, quality = 'high', reducedMotion = false, appear = 1 } = props;
  const { set, root } = useFigureSet(props);
  const analysis = mode === 'analysis';
  const spec = FIGURE_SPECS.coaching;
  const s = spec.scale;
  const placement = getPlacement('coaching');
  const source = useMemo(createPoseSource, []);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const chevrons = useRef<(THREE.Mesh | null)[]>([]);
  const waves = useRef<(THREE.Mesh | null)[]>([]);
  const waveGeometry = useMemo(() => Array.from({ length: WAVES }, () => new ArcTubeGeometry(28, 6)), []);
  useEffect(() => () => waveGeometry.forEach((g) => g.dispose()), [waveGeometry]);

  const mats = useExtraMaterials(
    set,
    (ms) => {
      const ring = Array.from({ length: 4 }, () => overlayMaterial(ms.accent, 0.8, { side: THREE.DoubleSide }));
      const chevron = [overlayMaterial(ms.secondary, 0.95), overlayMaterial(ms.secondary, 0.95)];
      const wave = Array.from({ length: WAVES }, () => overlayMaterial(ms.accent, 0.8));
      return {
        value: { ring, chevron, wave },
        materials: [...ring.map((m) => [m, 'accent'] as const), ...chevron.map((m) => [m, 'secondary'] as const), ...wave.map((m) => [m, 'accent'] as const)],
      };
    },
    [],
  );

  const write = (time: number) => {
    const raw = reducedMotion ? COACH_STATIC_T : COACH_STATIC_T + time * COACH_SPEED;
    const t = ((raw % COACH_PERIOD) + COACH_PERIOD) % COACH_PERIOD;
    sampleFigure('coaching', t, source.points);
    pinToCrown(source.points, placement.attach, s);
    source.version++;
    if (!analysis) return;
    const p = source.points;
    const knee = kneeInAngles(p);
    const cues = [cueStrength(knee.left), cueStrength(knee.right)];
    _out.subVectors(p[L.LEFT_HIP], p[L.RIGHT_HIP]).normalize();
    _up.set(0, 1, 0);
    const kneeIdx = [L.LEFT_KNEE, L.RIGHT_KNEE];
    for (let side = 0; side < 2; side++) {
      const k = p[kneeIdx[side]];
      const sign = side === 0 ? 1 : -1;
      for (let pulse = 0; pulse < 2; pulse++) {
        const ring = rings.current[side * 2 + pulse];
        if (!ring) continue;
        const u = reducedMotion ? 0.35 + 0.3 * pulse : (time * 0.75 + pulse * 0.5) % 1;
        ring.position.set(k.x, k.y, k.z + 0.012 * s);
        ring.scale.setScalar((0.042 + 0.034 * u) * s);
        setOverlayOpacity(set, ring.material as THREE.Material, 0.85 * cues[side] * Math.pow(1 - u, 1.3));
        ring.visible = cues[side] > 0.01;
      }
      const a = chevrons.current[side * 2];
      const b = chevrons.current[side * 2 + 1];
      if (a && b) {
        const pulseOut = reducedMotion ? 0 : 0.012 * s * (0.5 + 0.5 * Math.sin(time * 4));
        _u.copy(_out).multiplyScalar(sign);
        _tip.copy(k).addScaledVector(_u, 0.085 * s + pulseOut);
        placeChevron(a, b, _tip, _u, _up, 0.026 * s, 0.0036 * s);
        setOverlayOpacity(set, mats.chevron[side], 0.95 * cues[side]);
        a.visible = b.visible = cues[side] > 0.01;
      }
    }
    // Coach voice: arcs at the right ear, opening away from the head.
    headFrame(p, _head);
    const cue = Math.max(cues[0], cues[1]);
    _u.copy(_head.x).negate();
    for (let i = 0; i < WAVES; i++) {
      const w = waves.current[i];
      if (!w) continue;
      waveGeometry[i].update(p[L.RIGHT_EAR], _u, _head.y, (0.045 + 0.028 * i) * s, -0.7, 0.7, 0.0032 * s);
      const travel = reducedMotion ? 1 - i * 0.28 : 0.5 + 0.5 * Math.sin(time * 5 - i * 1.1);
      setOverlayOpacity(set, mats.wave[i], (0.18 + 0.72 * cue) * travel);
    }
  };

  const clock = useAnimationClock(!reducedMotion, FIGURE_POSE_PRIORITY, write);
  useLayoutEffect(() => {
    write(clock.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, reducedMotion, mats, appear]);

  return (
    <group ref={root} visible={appear > 0}>
      <FigureHanger set={set} attach={placement.attach} scale={s} />
      <Mannequin set={set} source={source} scale={s} quality={quality} markers={analysis} />
      {analysis ? (
        <>
          {mats.ring.map((m, i) => (
            <mesh key={`r${i}`} ref={(r) => void (rings.current[i] = r)} geometry={RING_GEOMETRY} material={m} renderOrder={3} visible={false} />
          ))}
          {[0, 1, 2, 3].map((i) => (
            <mesh key={`c${i}`} ref={(r) => void (chevrons.current[i] = r)} geometry={UNIT_CYLINDER} material={mats.chevron[i >> 1]} renderOrder={4} visible={false} />
          ))}
          {waveGeometry.map((g, i) => (
            <mesh key={`w${i}`} ref={(r) => void (waves.current[i] = r)} geometry={g} material={mats.wave[i]} renderOrder={3} frustumCulled={false} />
          ))}
        </>
      ) : null}
    </group>
  );
}
