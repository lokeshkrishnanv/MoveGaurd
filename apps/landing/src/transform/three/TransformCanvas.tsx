/**
 * The WebGL view of the transformation. Renders sceneAt(p) for the current scroll progress (or a fixed
 * p for reduced-motion stills) and writes the DOM label layer in the same frame. Frame loop is
 * 'demand': it renders when progress changes (the scroll driver calls invalidate), while the exercise
 * figure loops, and never while the section is off-screen.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { Group } from 'three';
import { StudioLighting } from '../../models';
import { CARD, PARTS, PART_FACE, PART_IDS, sceneAt, type CardPartId, type PartId, type SceneState } from '../scene/sceneAt';
import { clamp, lerp, smooth } from '../scene/math';
import type { Quality } from './geometry';
import { createDeviceMaterials, disposeAll } from './materials';
import { BackPart, BarrelPart, BatteryPart, BoardPart, DisplayPart, FlexPart, FramePart, LensParts, SensorPart, SocPart, type PartHandle, type Registry } from './parts';
import { MiniFigure, PoseLayer, type MiniFigureHandle, type PoseLayerHandle } from './skeletonView';
import { LabelOverlay } from './overlay';
import { PALETTES, bayerTexture, cardTexture, displayTexture, loadCanvasFonts, pcbTexture, type CardKind, type ThemeName } from './textures';

let clockWarningFiltered = false;
/** three 0.187 + R3F 9.8 log a one-off Clock deprecation warning per canvas; keep every other log. */
function filterClockWarning(): void {
  if (clockWarningFiltered) return;
  clockWarningFiltered = true;
  const prev = THREE.getConsoleFunction();
  THREE.setConsoleFunction((type, message, ...params) => {
    if (type === 'warn' && typeof message === 'string' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
    if (prev) prev(type, message, ...params);
    else console[type](message, ...params);
  });
}

export interface TransformCanvasProps {
  /** Scroll progress written by the anime.js scroll observer. */
  progress?: { readonly current: { p: number } };
  /** Fixed progress (reduced-motion stills). */
  fixedP?: number;
  /** Section on screen: render on demand; off screen: never. */
  active: boolean;
  quality: Quality;
  theme: ThemeName;
  overlay: RefObject<HTMLDivElement | null>;
  /** Receives the canvas invalidate function so the scroll driver can request frames. */
  invalidateRef?: MutableRefObject<(() => void) | null>;
  /** Loop the exercise figure (off under reduced motion). */
  animateLoops: boolean;
}

export default function TransformCanvas({ progress, fixedP, active, quality, theme, overlay, invalidateRef, animateLoops }: TransformCanvasProps) {
  filterClockWarning();
  return (
    <Canvas
      frameloop={active ? 'demand' : 'never'}
      dpr={[1, quality === 'high' ? 1.75 : 1.5]}
      camera={{ position: [0, 0, 5], fov: 30, near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
      style={{ position: 'absolute', inset: 0 }}
      aria-hidden="true"
      onCreated={(st) => {
        if (invalidateRef) invalidateRef.current = st.invalidate;
      }}
    >
      <Scene progress={progress} fixedP={fixedP} active={active} quality={quality} theme={theme} overlay={overlay} invalidateRef={invalidateRef} animateLoops={animateLoops} />
    </Canvas>
  );
}

const CARD_KINDS: readonly CardKind[] = ['risk', 'explanation', 'exercise', 'progress', 'passport'];
const PASSPORT: readonly CardKind[] = ['passport'];
const RISK: readonly CardKind[] = ['risk'];
const PROGRESS: readonly CardKind[] = ['progress'];
const BATTERY_FACES: readonly CardKind[] = ['explanation', 'exercise'];

function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void loadCanvasFonts().then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

function Scene({ progress, fixedP, active, quality: q, theme, overlay, invalidateRef, animateLoops }: TransformCanvasProps) {
  const invalidate = useThree((s) => s.invalidate);
  const fontsReady = useFontsReady();
  const pal = PALETTES[theme];

  // Device textures and materials (one set per canvas).
  const device = useMemo(() => {
    const textures = { display: displayTexture(), bayer: bayerTexture(), pcb: pcbTexture() };
    return { textures, mats: createDeviceMaterials(q, textures) };
    // fontsReady: the display texture uses the web fonts, so rebuild once they arrive.
  }, [q, fontsReady]);
  useLayoutEffect(
    () => () => {
      disposeAll(device.mats);
      Object.values(device.textures).forEach((t) => t.dispose());
    },
    [device],
  );

  // Card textures: redrawn in place when the theme or fonts change.
  const cardTex = useRef<Partial<Record<CardKind, THREE.CanvasTexture>>>({});
  const [cards, setCards] = useState<Partial<Record<CardKind, THREE.Texture>>>({});
  useLayoutEffect(() => {
    for (const k of CARD_KINDS) cardTex.current[k] = cardTexture(k, theme, CARD.w, CARD.h, q, cardTex.current[k]);
    setCards({ ...cardTex.current });
    invalidate();
  }, [theme, q, fontsReady, invalidate]);
  useEffect(
    () => () => {
      Object.values(cardTex.current).forEach((t) => t?.dispose());
      cardTex.current = {};
    },
    [],
  );

  useEffect(() => {
    if (active) invalidate();
  }, [active, invalidate]);
  useEffect(
    () => () => {
      if (invalidateRef) invalidateRef.current = null;
    },
    [invalidateRef],
  );

  const reg: Registry = useRef<Partial<Record<PartId, PartHandle>>>({});
  const pose = useRef<PoseLayerHandle>(null);
  const mini = useRef<MiniFigureHandle>(null);
  const rays = useRef<Group>(null);
  const raysLine = useRef<{ material: { opacity: number } } | null>(null);
  const labels = useRef<LabelOverlay | null>(null);
  const time = useRef(0);

  useLayoutEffect(() => {
    labels.current = overlay.current ? new LabelOverlay(overlay.current) : null;
  }, [overlay]);

  const edge = pal.cardEdge;
  const cardProps = useMemo(
    () => ({
      back: { textures: cards, kinds: PASSPORT, edgeColor: edge },
      board: { textures: cards, kinds: RISK, edgeColor: edge },
      flex: { textures: cards, kinds: PROGRESS, edgeColor: edge },
      battery: { textures: cards, kinds: BATTERY_FACES, edgeColor: edge, figure: <MiniFigure ref={mini} colour={pal.viz} /> },
    }),
    [cards, edge, pal.viz],
  );

  const rayPoints = useMemo(() => buildRays(q === 'high' ? 14 : 9), [q]);

  useFrame((st, delta) => {
    const p = fixedP ?? progress?.current.p ?? 0;
    const { width, height } = st.size;
    const s = sceneAt(p, { aspect: width / Math.max(1, height) });
    const cam = st.camera as THREE.PerspectiveCamera;
    cam.position.set(...s.camera.pos);
    cam.lookAt(...s.camera.target);
    if (cam.fov !== s.camera.fov) {
      cam.fov = s.camera.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    for (const id of PART_IDS) {
      const h = reg.current[id];
      if (h) applyPart(id, h, s);
    }
    const r = rays.current;
    if (r) {
      r.visible = s.rays > 0.002;
      if (r.visible) {
        r.position.set(...s.device.pos);
        r.quaternion.set(...s.device.quat);
        const k = s.device.scale[0];
        r.scale.set(k, k, k * Math.max(0.001, s.explodeDepth));
        if (raysLine.current) raysLine.current.material.opacity = s.rays * 0.85;
      }
    }
    pose.current?.update(s);
    const looping = animateLoops && s.miniFigure > 0.001;
    if (looping) time.current += Math.min(delta, 1 / 20);
    mini.current?.update(s.miniFigure, time.current, looping);
    labels.current?.update(s, cam, width, height);
    if (looping) invalidate();
  });

  return (
    <>
      <StudioLighting mode="split" intensity={theme === 'dark' ? 0.92 : 1} />
      <DisplayPart reg={reg} q={q} mats={device.mats} />
      <FramePart reg={reg} q={q} mats={device.mats} />
      <SensorPart reg={reg} q={q} mats={device.mats} />
      <BarrelPart reg={reg} q={q} mats={device.mats} />
      <LensParts reg={reg} q={q} mats={device.mats} />
      <SocPart reg={reg} q={q} mats={device.mats} />
      <BoardPart reg={reg} q={q} mats={device.mats} card={cardProps.board} />
      <BatteryPart reg={reg} q={q} mats={device.mats} card={cardProps.battery} />
      <BackPart reg={reg} q={q} mats={device.mats} card={cardProps.back} />
      <FlexPart reg={reg} q={q} mats={device.mats} card={cardProps.flex} />
      <group ref={rays} visible={false}>
        <Line
          ref={(el) => {
            raysLine.current = el as unknown as { material: { opacity: number } } | null;
          }}
          points={rayPoints}
          segments
          color={pal.viz}
          lineWidth={1.5}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </group>
      <PoseLayer ref={pose} q={q} pal={pal} jointColour={theme === 'dark' ? '#f3eee4' : '#1d1b19'} />
    </>
  );
}

/** Light rays in device space, in explode units (z is multiplied by the explode depth each frame). */
function buildRays(n: number): [number, number, number][] {
  const cx = PARTS.sensor.home[0];
  const cy = PARTS.sensor.home[1];
  const zStart = -1.95;
  const zLens = PARTS.lens2.explodeZ;
  const zSensor = PARTS.sensor.explodeZ - 0.02;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const start: [number, number, number] = [cx + c * 0.17, cy + s * 0.17, zStart];
    const lens: [number, number, number] = [cx + c * 0.04, cy + s * 0.04, zLens];
    const end: [number, number, number] = [cx - c * 0.012, cy - s * 0.012, zSensor];
    pts.push(start, lens, lens, end);
  }
  return pts;
}

function applyPart(id: PartId, h: PartHandle, s: SceneState): void {
  const ps = s.parts[id];
  const g = h.group;
  g.position.set(...ps.pos);
  g.quaternion.set(...ps.quat);
  g.scale.set(...ps.scale);
  if (h.sensorActive) h.sensorActive.emissiveIntensity = s.sensorGlow * 1.15;
  if (h.card) {
    const face = PART_FACE[id as CardPartId];
    const m = ps.morph;
    const fade = smooth(m, 0.1, 0.6);
    // The physical part cross-fades out at its own size while the card grows from its outline: never a
    // stretched board, cable or connector poking out of the card frame.
    const bodyOut = smooth(m, 0.05, 0.5);
    h.body.visible = bodyOut < 0.999;
    for (const mat of h.fade) mat.opacity = 1 - bodyOut;
    const cg = h.card.group;
    cg.visible = fade > 0.001;
    cg.scale.set(lerp(face[0] / CARD.w, 1, m), lerp(face[1] / CARD.h, 1, m), 1);
    h.card.body.opacity = fade;
    if (h.card.faces.length === 2) {
      const swap = s.exerciseSwap;
      h.card.faces[0]!.opacity = fade * (1 - swap);
      h.card.faces[1]!.opacity = fade * swap;
      h.card.faces[0]!.visible = fade * (1 - swap) > 0.001;
      h.card.faces[1]!.visible = fade * swap > 0.001;
    } else {
      for (const f of h.card.faces) f.opacity = fade;
    }
    g.visible = true;
    return;
  }
  if (h.fade.length) {
    const o = clamp(ps.opacity);
    for (const mat of h.fade) mat.opacity = o;
    g.visible = o > 0.002;
    return;
  }
  g.visible = true;
}
