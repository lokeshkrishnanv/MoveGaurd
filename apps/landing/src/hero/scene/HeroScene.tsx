/**
 * The hero's 3D scene: studio lighting, the ceiling anchor fixture, the cord and the hanging model rendered
 * twice (anatomy on the A side, analysis on the B side) with complementary world-space clipping planes.
 * The frame loop advances the physics, poses the pendulum, updates the planes and writes the DOM wipe,
 * all from the same projected points in the same frame.
 */
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getCurrentTheme, subscribeTheme, type ThemeName } from '@moveguard/ui';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { StudioLighting, useVariationReady, VariationModel, type ModelQuality, type VariationId } from '../../models';
import { objectMeta } from '../objectLabel';
import { clearShift, stepAnalysis, writeClip, type HeroBridge } from '../bridge';
import { canvasToWorld, modelScale, physicsFor, type HeroLayout } from '../layout';
import { getVariation } from '../variations';
import { halfPlanePolygon, toClipPath } from '../wipe/geometry';

let consoleFiltered = false;
/** three 0.187 warns once per Canvas that THREE.Clock (used inside R3F 9.8) is deprecated: drop only that. */
function filterClockWarning(): void {
  if (consoleFiltered) return;
  consoleFiltered = true;
  const prev = THREE.getConsoleFunction();
  THREE.setConsoleFunction((type, message, ...params) => {
    if (type === 'warn' && typeof message === 'string' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
    if (prev) prev(type, message, ...params);
    else console[type](message, ...params);
  });
}

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const CORD_RADIUS_PX = 0.85;

const steel = new THREE.MeshStandardMaterial({ color: '#8d8880', metalness: 0.65, roughness: 0.34 });
const cordGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
const fixtureGeometry = new THREE.CylinderGeometry(1, 1.15, 1, 24);
const fixtureEye = new THREE.TorusGeometry(1, 0.32, 8, 20);

interface Planes {
  a: THREE.Plane;
  b: THREE.Plane;
  listA: THREE.Plane[];
  listB: THREE.Plane[];
}

interface ModelPairProps {
  id: VariationId;
  planes: Planes;
  appear: number;
  quality: ModelQuality;
  reducedMotion: boolean;
}

/** Current site theme, kept in sync with the theme switch. */
function useSiteTheme(): ThemeName {
  const [theme, setThemeState] = useState<ThemeName>(() => getCurrentTheme());
  useEffect(() => subscribeTheme(setThemeState), []);
  return theme;
}

function ModelPair({ id, planes, appear, quality, reducedMotion }: ModelPairProps) {
  const v = getVariation(id);
  const theme = useSiteTheme();
  const common = { accent: v.accent, secondaryAccent: v.secondary, appear, quality, reducedMotion };
  // On the light analysis surface, bright accents (lemon, mint, sky) wash out: use the accessible ink shade
  // for lines/markers and the base accent as the secondary colour.
  const analysis = theme === 'light' ? { ...common, accent: v.ink, secondaryAccent: v.accent } : common;
  // Every variation shows its own model; 04 Knee Alignment is the frontal knee with the knee-in angle.
  return (
    <>
      <VariationModel id={id} mode="anatomy" clippingPlanes={planes.listA} {...common} />
      <VariationModel id={id} mode="analysis" clippingPlanes={planes.listB} {...analysis} />
    </>
  );
}

interface RigProps {
  bridge: HeroBridge;
  layout: HeroLayout;
  shown: VariationId;
  appear: number;
  quality: ModelQuality;
  reducedMotion: boolean;
  /**
   * The rig started (true) or stopped (false) drawing the cord with its object. Until it is live the
   * hero keeps the wipe, physics and controls on the DOM side.
   */
  onLiveChange: (live: boolean) => void;
}

function PendulumRig({ bridge, layout, shown, appear, quality, reducedMotion, onLiveChange }: RigProps) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  // The cord, fixture and hit area exist only together with the object: never a cord hanging empty
  // while the shown model's meshes are still being built (slow devices, a switch to an unbuilt model).
  const modelReady = useVariationReady(shown, quality);
  const live = useRef(false);
  const setLive = (on: boolean) => {
    if (live.current === on) return;
    live.current = on;
    bridge.live = on;
    if (!on) bridge.hit.valid = false;
    onLiveChange(on);
  };
  const setLiveRef = useRef(setLive);
  setLiveRef.current = setLive;
  useEffect(() => () => setLiveRef.current(false), []);
  const planes = useMemo<Planes>(() => {
    const a = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    const b = a.clone().negate();
    return { a, b, listA: [a], listB: [b] };
  }, []);
  const rig = useRef<THREE.Group>(null);
  const twist = useRef<THREE.Group>(null);
  const cord = useRef<THREE.Mesh>(null);
  const fixture = useRef<THREE.Group>(null);
  const tmp = useMemo(
    () => ({
      anchor: new THREE.Vector3(),
      hang: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      up: new THREE.Vector3(),
      eye: new THREE.Vector3(),
      probe: new THREE.Vector3(),
      bottom: new THREE.Vector3(),
      ndc: new THREE.Vector3(),
      edgeA: new THREE.Vector3(),
      edgeB: new THREE.Vector3(),
    }),
    [],
  );

  const meta = objectMeta(shown);
  const scale = modelScale(layout, meta);

  useLayoutEffect(() => {
    camera.position.set(0, 0, layout.cameraDistance);
    camera.near = Math.max(0.05, layout.cameraDistance * 0.2);
    camera.far = layout.cameraDistance * 3 + 20;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [camera, layout]);

  useEffect(() => {
    bridge.swing.setParams(physicsFor(layout, meta, scale));
  }, [bridge, layout, meta, scale]);

  useFrame((state, delta) => {
    if (!modelReady) {
      // Not drawing: the hero's DOM side keeps the wipe at rest (and runs the analysis slide).
      setLive(false);
      return;
    }
    const { anchor, hang, dir, up, eye, probe, bottom, ndc, edgeA, edgeB } = tmp;
    const swing = bridge.swing;
    swing.update(delta);
    const s = swing.pendulum.state;

    const aw = canvasToWorld(layout, layout.anchor);
    anchor.set(aw.x, aw.y, 0);
    const cordLength = layout.cordLength / layout.ppu;
    dir.set(Math.sin(s.theta) * Math.cos(s.phi), -Math.cos(s.theta) * Math.cos(s.phi), Math.sin(s.phi)).normalize();
    hang.copy(anchor).addScaledVector(dir, cordLength);

    if (rig.current) {
      rig.current.position.copy(hang);
      rig.current.quaternion.setFromUnitVectors(DOWN, dir);
    }
    if (twist.current) twist.current.rotation.y = meta.defaultYaw + s.psi;
    if (cord.current) {
      const r = CORD_RADIUS_PX / layout.ppu;
      cord.current.position.copy(anchor).add(hang).multiplyScalar(0.5);
      cord.current.quaternion.setFromUnitVectors(UP, up.copy(dir).negate());
      cord.current.scale.set(r, cordLength, r);
    }
    if (fixture.current) fixture.current.position.copy(anchor);

    // Same points, projected for the DOM wipe and for pointer hit tests.
    state.camera.updateMatrixWorld();
    const w = state.size.width;
    const h = state.size.height;
    const project = (v: THREE.Vector3) => {
      ndc.copy(v).project(state.camera);
      return { x: ((ndc.x + 1) / 2) * w, y: ((1 - ndc.y) / 2) * h };
    };
    const P = project(anchor);
    const Q = project(hang);
    bottom.copy(hang).addScaledVector(dir, meta.height * scale);
    const B = project(bottom);
    const hit = bridge.hit;
    hit.valid = true;
    hit.anchor = P;
    hit.top = Q;
    hit.bottom = B;
    hit.radius = (meta.width * scale * layout.ppu) / 2;
    hit.lengthPx = layout.cordLength + 0.48 * meta.height * scale * layout.ppu;

    // The edge is the cord, slid left (parallel, in screen space) while the analysis view is on, so the whole
    // hero turns State B while the object stays in its own zone.
    const shiftPx = stepAnalysis(bridge, delta, reducedMotion) * clearShift(P, Q, h);
    const EP = shiftPx > 0 ? { x: P.x - shiftPx, y: P.y } : P;
    const EQ = shiftPx > 0 ? { x: Q.x - shiftPx, y: Q.y } : Q;
    const unproject = (p: { x: number; y: number }, out: THREE.Vector3) =>
      out.set((p.x / w) * 2 - 1, 1 - (p.y / h) * 2, 0.5).unproject(state.camera);

    // Split plane through the eye and two points on the edge: it projects exactly onto the screen line.
    eye.setFromMatrixPosition(state.camera.matrixWorld);
    if (shiftPx > 0) {
      unproject(EP, edgeA);
      unproject(EQ, edgeB);
      unproject({ x: EP.x - 10, y: EP.y }, probe); // screen-left of the line: the A side
    } else {
      edgeA.copy(anchor);
      edgeB.copy(hang);
      probe.set(anchor.x - 10, anchor.y, 0);
    }
    planes.a.setFromCoplanarPoints(eye, edgeA, edgeB);
    if (planes.a.distanceToPoint(probe) < 0) planes.a.negate();
    planes.b.copy(planes.a).negate();

    const win = layout.window;
    const poly = halfPlanePolygon(win, { x: EP.x + win.x, y: EP.y + win.y }, { x: EQ.x + win.x, y: EQ.y + win.y }, -1);
    writeClip(bridge, toClipPath(poly));
    // This frame draws the cord with its object: the controls may act on it from now on.
    setLive(true);
  }, -4);

  const fx = 7 / layout.ppu;
  return (
    <>
      {modelReady ? (
        <>
          <group ref={fixture}>
            <mesh geometry={fixtureGeometry} material={steel} scale={[fx, 4 / layout.ppu, fx]} position={[0, 2 / layout.ppu, 0]} />
            <mesh geometry={fixtureEye} material={steel} scale={2.6 / layout.ppu} position={[0, -2.2 / layout.ppu, 0]} />
          </group>
          <mesh ref={cord} geometry={cordGeometry} material={steel} frustumCulled={false} />
        </>
      ) : null}
      <group ref={rig}>
        <group ref={twist}>
          <group scale={scale}>
            <ModelPair key={shown} id={shown} planes={planes} appear={appear} quality={quality} reducedMotion={reducedMotion} />
          </group>
        </group>
      </group>
    </>
  );
}

class CanvasBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface HeroSceneProps extends RigProps {
  active: boolean;
  dprMax: number;
  onUnavailable: () => void;
  onSoftwareRenderer: () => void;
}

export default function HeroScene({ active, dprMax, onUnavailable, onSoftwareRenderer, ...rig }: HeroSceneProps) {
  filterClockWarning();
  return (
    <CanvasBoundary onError={onUnavailable}>
      <Canvas
        frameloop={active ? 'always' : 'never'}
        dpr={[1, dprMax]}
        camera={{ fov: rig.layout.fov, near: 0.1, far: 100, position: [0, 0, rig.layout.cameraDistance] }}
        gl={{ localClippingEnabled: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1, antialias: true, alpha: true }}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        onCreated={({ gl }) => {
          const ctx = gl.getContext();
          const ext = ctx.getExtension('WEBGL_debug_renderer_info');
          const renderer = String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
          if (/swiftshader|llvmpipe|software/i.test(renderer)) onSoftwareRenderer();
        }}
      >
        <StudioLighting mode="split" />
        <PendulumRig {...rig} />
      </Canvas>
    </CanvasBoundary>
  );
}
