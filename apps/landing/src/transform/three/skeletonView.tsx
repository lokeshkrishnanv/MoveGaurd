/**
 * The pose layer: sensor pixels that fly out as instanced points and settle into the 33-landmark
 * skeleton, the bone lines, the movement features (knee angle arcs, alignment lines) and the looping
 * demonstration figure shown on the exercise card. All per-frame updates write to refs.
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { Line } from '@react-three/drei';
import { Color, InstancedMesh, Matrix4, MeshBasicMaterial, type Group } from 'three';
import type { Line2, LineSegments2 } from 'three-stdlib';
import { LANDMARK, LANDMARK_COUNT } from '@moveguard/core';
import { CARD, writePoints, type SceneState } from '../scene/sceneAt';
import { BONES, buildPointLayout, demoSquatJoints, exampleSkeleton, landmarkSideOf, particlesPerBone } from '../scene/skeleton';
import { pointSphere, type Quality } from './geometry';
import { EXERCISE_FIGURE_AREA, type Palette } from './textures';

export interface PoseLayerHandle {
  update(state: SceneState): void;
}

export interface MiniFigureHandle {
  update(opacity: number, timeSec: number, animate: boolean): void;
}

type V3 = [number, number, number];

function joint(j: Float32Array, i: number): V3 {
  return [j[i * 3]!, j[i * 3 + 1]!, j[i * 3 + 2]!];
}

function arcPoints(j: Float32Array, a: number, b: number, c: number, radius: number, steps = 18): V3[] {
  const k = joint(j, b);
  const u = joint(j, a).map((v, i) => v - k[i]!) as V3;
  const w = joint(j, c).map((v, i) => v - k[i]!) as V3;
  const lu = Math.hypot(...u) || 1;
  const lw = Math.hypot(...w) || 1;
  const nu = u.map((v) => v / lu) as V3;
  const nw = w.map((v) => v / lw) as V3;
  const theta = Math.acos(Math.max(-1, Math.min(1, nu[0] * nw[0] + nu[1] * nw[1] + nu[2] * nw[2])));
  const s = Math.sin(theta) || 1;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const fa = Math.sin((1 - t) * theta) / s;
    const fb = Math.sin(t * theta) / s;
    pts.push([k[0] + (nu[0] * fa + nw[0] * fb) * radius, k[1] + (nu[1] * fa + nw[1] * fb) * radius, k[2] + (nu[2] * fa + nw[2] * fb) * radius]);
  }
  return pts;
}

function sideColour(i: number, pal: Palette, centre: string): string {
  const s = landmarkSideOf(i);
  return s === 'left' ? pal.left : s === 'right' ? pal.right : centre;
}

interface Props {
  q: Quality;
  pal: Palette;
  jointColour: string;
}

const _m = new Matrix4();
const POINT_RADIUS = 0.024;

export const PoseLayer = forwardRef<PoseLayerHandle, Props>(function PoseLayer({ q, pal, jointColour }, ref) {
  const model = exampleSkeleton();
  const layout = useMemo(() => buildPointLayout(model, particlesPerBone(q)), [model, q]);
  const buffers = useMemo(() => ({ pos: new Float32Array(layout.count * 3), size: new Float32Array(layout.count) }), [layout]);
  const points = useRef<InstancedMesh>(null);
  const skeleton = useRef<Group>(null);
  const bones = useRef<LineSegments2>(null);
  const featureRefs = useRef<(Line2 | LineSegments2 | null)[]>([]);

  const pointMaterial = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useLayoutEffect(() => () => pointMaterial.dispose(), [pointMaterial]);

  // Per-instance colours by body side (refreshed with the theme).
  useLayoutEffect(() => {
    const mesh = points.current;
    if (!mesh) return;
    const c = new Color();
    for (let i = 0; i < layout.count; i++) mesh.setColorAt(i, c.set(sideColour(layout.source[i]!, pal, jointColour)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [layout, pal, jointColour]);

  const j = model.joints;
  const boneSegments = useMemo(() => BONES.flatMap(([a, b]) => [joint(j, a), joint(j, b)]), [j]);
  const boneColours = useMemo(
    () =>
      BONES.flatMap(([a, b]) => {
        const sa = landmarkSideOf(a);
        const sb = landmarkSideOf(b);
        const col = sa === sb && sa !== 'centre' ? (sa === 'left' ? pal.left : pal.right) : pal.viz;
        const rgb = new Color(col);
        return [rgb, rgb];
      }),
    [pal],
  );

  const L = LANDMARK;
  const features = useMemo(() => {
    const align = (hip: number, ankle: number): V3[] => [joint(j, hip), joint(j, ankle)];
    // Inward-offset marker on the right knee: perpendicular from the knee to the hip-ankle line.
    const h = joint(j, L.RIGHT_HIP);
    const a = joint(j, L.RIGHT_ANKLE);
    const k = joint(j, L.RIGHT_KNEE);
    const d = a.map((v, i) => v - h[i]!) as V3;
    const t = ((k[0] - h[0]) * d[0] + (k[1] - h[1]) * d[1] + (k[2] - h[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1);
    const foot: V3 = [h[0] + d[0] * t, h[1] + d[1] * t, h[2] + d[2] * t];
    return [
      { pts: arcPoints(j, L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE, 0.075), color: pal.left, width: 2.2, dashed: false },
      { pts: arcPoints(j, L.RIGHT_HIP, L.RIGHT_KNEE, L.RIGHT_ANKLE, 0.075), color: pal.right, width: 2.2, dashed: false },
      { pts: align(L.LEFT_HIP, L.LEFT_ANKLE), color: pal.viz, width: 1.2, dashed: true },
      { pts: align(L.RIGHT_HIP, L.RIGHT_ANKLE), color: pal.viz, width: 1.2, dashed: true },
      { pts: [k, foot], color: pal.moderate, width: 2.4, dashed: false },
      { pts: [[-0.3, 0, 0], [0.3, 0, 0]] as V3[], color: pal.viz, width: 1, dashed: false },
    ];
  }, [j, pal, L]);

  useImperativeHandle(
    ref,
    () => ({
      update(state) {
        const sk = state.skeleton;
        const mesh = points.current;
        if (mesh) {
          const show = sk.points > 0.001;
          mesh.visible = show;
          if (show) {
            writePoints(state, layout, buffers.pos, buffers.size);
            for (let i = 0; i < layout.count; i++) {
              const s = buffers.size[i]! * POINT_RADIUS;
              _m.makeScale(s, s, s).setPosition(buffers.pos[i * 3]!, buffers.pos[i * 3 + 1]!, buffers.pos[i * 3 + 2]!);
              mesh.setMatrixAt(i, _m);
            }
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
          }
        }
        const g = skeleton.current;
        if (g) {
          const visible = sk.bones > 0.001 || sk.features > 0.001;
          g.visible = visible;
          if (visible) {
            g.position.set(...sk.pose.pos);
            g.quaternion.set(...sk.pose.quat);
            g.scale.set(...sk.pose.scale);
            if (bones.current) bones.current.material.opacity = sk.bones;
            featureRefs.current.forEach((line, i) => {
              if (!line) return;
              line.material.opacity = sk.features * (i >= 2 && i <= 3 ? 0.7 : 1);
              line.visible = sk.features > 0.001;
            });
          }
        }
      },
    }),
    [layout, buffers],
  );

  return (
    <>
      <instancedMesh ref={points} args={[pointSphere(q), pointMaterial, layout.count]} frustumCulled={false} visible={false} />
      <group ref={skeleton} visible={false}>
        <Line ref={bones} points={boneSegments} vertexColors={boneColours} segments lineWidth={2.4} transparent opacity={0} depthWrite={false} />
        {features.map((f, i) => (
          <Line
            key={i}
            ref={(el: Line2 | LineSegments2 | null) => {
              featureRefs.current[i] = el;
            }}
            points={f.pts}
            color={f.color}
            lineWidth={f.width}
            dashed={f.dashed}
            dashSize={0.02}
            gapSize={0.016}
            transparent
            opacity={0}
            depthWrite={false}
          />
        ))}
      </group>
    </>
  );
});

/** Looping demonstration squat drawn on the exercise card (lives inside the card's group). */
export const MiniFigure = forwardRef<MiniFigureHandle, { colour: string }>(function MiniFigure({ colour }, ref) {
  const line = useRef<LineSegments2>(null);
  const joints = useMemo(() => new Float32Array(LANDMARK_COUNT * 3), []);
  const segs = useMemo(() => new Float32Array(BONES.length * 6), []);
  const placement = useMemo(() => {
    const a = EXERCISE_FIGURE_AREA;
    const cx = ((a.x0 + a.x1) / 2 - 0.5) * CARD.w;
    const floor = (0.5 - (a.y1 * 560 - 44) / 560) * CARD.h;
    return { pos: [cx, floor, CARD.d / 2 + 0.07] as V3, scale: 0.4 };
  }, []);
  const initial = useMemo(() => {
    demoSquatJoints(0.9, joints);
    return BONES.flatMap(([a, b]) => [joint(joints, a), joint(joints, b)]);
  }, [joints]);
  useImperativeHandle(
    ref,
    () => ({
      update(opacity, timeSec, animate) {
        const fl = line.current;
        if (!fl) return;
        fl.material.opacity = opacity;
        fl.visible = opacity > 0.001;
        if (!fl.visible || !animate) return;
        demoSquatJoints(timeSec, joints);
        let k = 0;
        for (const [a, b] of BONES) {
          for (const idx of [a, b]) {
            segs[k++] = joints[idx * 3]!;
            segs[k++] = joints[idx * 3 + 1]!;
            segs[k++] = joints[idx * 3 + 2]!;
          }
        }
        fl.geometry.setPositions(segs);
      },
    }),
    [joints, segs],
  );
  return (
    <group position={placement.pos} scale={placement.scale} rotation={[0, -1.05, 0]}>
      {/* Drawn after the transparent card faces (renderOrder 3-4), which would otherwise paint over it. */}
      <Line ref={line} points={initial} color={colour} segments lineWidth={2} transparent opacity={0} depthWrite={false} renderOrder={6} />
    </group>
  );
});
