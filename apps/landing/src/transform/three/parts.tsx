/**
 * The procedural smartphone, split into the persistent parts that sceneAt() moves: display stack,
 * outer casing, flex cables, logic board, processing module, battery, image sensor, lens assembly,
 * four lens elements and the back glass with its camera plateau. Card parts also carry the interface
 * card they turn into. Every part registers its groups and fading materials in a shared registry that
 * the frame driver writes to (no React state per frame).
 */
import { useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from 'react';
import { MeshBasicMaterial, MeshStandardMaterial, type Group, type Material, type Texture } from 'three';
import { CARD, PHONE, SENSOR_ACTIVE_HALF, SENSOR_FACE_Z, type CardPartId, type PartId } from '../scene/sceneAt';
import { FLASH_R, FLASH_XY, LENS_COVERS, LENS_COVER_R, PLATEAU_XY, SENSOR_DOT_R, SENSOR_DOT_XY } from './plateau';
import { box, lensElement, rim, ring, roundedPlane, slab, zCylinder, type Quality } from './geometry';
import { disposeAll, fadeCopies, type DeviceMaterials } from './materials';
import type { CardKind } from './textures';

export interface CardHandle {
  group: Group;
  body: MeshStandardMaterial;
  faces: MeshBasicMaterial[];
}

export interface PartHandle {
  group: Group;
  body: Group;
  /** Materials of the physical part that fade (cards, processing module). */
  fade: Material[];
  card?: CardHandle;
  sensorActive?: MeshStandardMaterial;
}

export type Registry = MutableRefObject<Partial<Record<PartId, PartHandle>>>;

interface PartProps {
  reg: Registry;
  q: Quality;
  mats: DeviceMaterials;
}

const FLIP: [number, number, number] = [0, Math.PI, 0];

function usePartRegistration(reg: Registry, id: PartId, group: MutableRefObject<Group | null>, body: MutableRefObject<Group | null>, extra: () => Omit<PartHandle, 'group' | 'body'>) {
  useLayoutEffect(() => {
    if (!group.current || !body.current) return;
    reg.current[id] = { group: group.current, body: body.current, ...extra() };
    return () => {
      delete reg.current[id];
    };
    // `extra` reads refs/materials that are stable for the lifetime of the part.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reg, id]);
}

function PartShell({
  reg,
  id,
  children,
  fade = [],
  card,
  sensorActive,
  outside,
}: {
  reg: Registry;
  id: PartId;
  children: ReactNode;
  fade?: Material[];
  card?: () => CardHandle | undefined;
  sensorActive?: MeshStandardMaterial;
  /** Rendered beside the body (not affected by the body's morph scale), e.g. the interface card. */
  outside?: ReactNode;
}) {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  usePartRegistration(reg, id, group, body, () => ({ fade, card: card?.(), sensorActive }));
  return (
    <group ref={group} visible={false}>
      <group ref={body}>{children}</group>
      {outside}
    </group>
  );
}

// ───────────────────────── persistent parts ─────────────────────────

export function DisplayPart({ reg, q, mats }: PartProps) {
  return (
    <PartShell reg={reg} id="display">
      <mesh geometry={slab(0.726, 1.506, 0.104, 0.012, 0.003, q)} material={mats.blackGlass} />
      <mesh geometry={roundedPlane(0.69, 1.468, 0.088, q)} material={mats.screen} position={[0, 0, 0.0063]} />
      <mesh geometry={roundedPlane(0.17, 0.05, 0.025, q)} material={mats.island} position={[0, 0.664, 0.0066]} />
    </PartShell>
  );
}

/** Antenna band inlay depth into the frame wall, and how far its face stands proud of the wall. */
const BAND_DEPTH = 0.022;
const BAND_PROUD = 0.0006;

export function FramePart({ reg, q, mats }: PartProps) {
  const hw = PHONE.w / 2;
  const hh = PHONE.h / 2;
  const bandX = hw - BAND_DEPTH / 2 + BAND_PROUD;
  const bandY = hh - BAND_DEPTH / 2 + BAND_PROUD;
  return (
    <PartShell reg={reg} id="frame">
      <mesh geometry={ring(PHONE.w, PHONE.h, PHONE.r, 0.022, 0.082, 0.006, q)} material={mats.aluminium} />
      <mesh geometry={slab(0.704, 1.484, 0.095, 0.006, 0.0015, q)} material={mats.midplate} position={[0, 0, -0.006]} />
      {/* Side buttons: power (right), action + volume (left). */}
      <mesh geometry={box(0.012, 0.17, 0.03)} material={mats.aluminium} position={[hw + 0.004, 0.24, 0]} />
      <mesh geometry={box(0.012, 0.06, 0.03)} material={mats.aluminium} position={[-hw - 0.004, 0.47, 0]} />
      <mesh geometry={box(0.012, 0.11, 0.03)} material={mats.aluminium} position={[-hw - 0.004, 0.32, 0]} />
      <mesh geometry={box(0.012, 0.11, 0.03)} material={mats.aluminium} position={[-hw - 0.004, 0.18, 0]} />
      {/* Antenna bands: inlaid in the frame wall, their outer face flush with it (a hair proud, so the
          two faces never z-fight), instead of ticks standing off the edge. */}
      {[
        [bandX, hh - 0.14],
        [-bandX, hh - 0.14],
        [bandX, -hh + 0.14],
        [-bandX, -hh + 0.14],
      ].map(([x, y], i) => (
        <mesh key={i} geometry={box(BAND_DEPTH, 0.008, 0.06)} material={mats.band} position={[x!, y!, 0]} />
      ))}
      {[
        [0.18, bandY],
        [-0.18, -bandY],
      ].map(([x, y], i) => (
        <mesh key={`tb${i}`} geometry={box(0.008, BAND_DEPTH, 0.06)} material={mats.band} position={[x!, y!, 0]} />
      ))}
    </PartShell>
  );
}

export function SensorPart({ reg, q, mats }: PartProps) {
  return (
    <PartShell reg={reg} id="sensor" sensorActive={mats.sensorActive as MeshStandardMaterial}>
      <mesh geometry={slab(0.13, 0.13, 0.012, 0.024, 0.002, q)} material={mats.sensorBase} />
      <mesh geometry={roundedPlane(0.108, 0.108, 0.006, q)} material={mats.sensorFrame} position={[0, 0, SENSOR_FACE_Z + 0.0003]} rotation={FLIP} />
      <mesh geometry={roundedPlane(SENSOR_ACTIVE_HALF * 2, SENSOR_ACTIVE_HALF * 2, 0.002, q)} material={mats.sensorActive} position={[0, 0, SENSOR_FACE_Z]} rotation={FLIP} />
    </PartShell>
  );
}

export function BarrelPart({ reg, q, mats }: PartProps) {
  return (
    <PartShell reg={reg} id="barrel">
      <mesh geometry={slab(0.17, 0.17, 0.02, 0.03, 0.004, q)} material={mats.housing} />
      <mesh geometry={zCylinder(0.048, 0.048, 0.032, false, q)} material={mats.barrel} position={[0, 0, -0.031]} />
      <mesh geometry={rim(0.048, 0.004, q)} material={mats.coverRing} position={[0, 0, -0.047]} />
      <mesh geometry={zCylinder(0.04, 0.04, 0.002, false, q)} material={mats.aperture} position={[0, 0, -0.0475]} />
    </PartShell>
  );
}

const LENSES: { id: PartId; r: number; c: number }[] = [
  { id: 'lens0', r: 0.054, c: 0.017 },
  { id: 'lens1', r: 0.05, c: 0.015 },
  { id: 'lens2', r: 0.046, c: 0.014 },
  { id: 'lens3', r: 0.042, c: 0.012 },
];

export function LensParts({ reg, q, mats }: PartProps) {
  return (
    <>
      {LENSES.map((l) => (
        <PartShell key={l.id} reg={reg} id={l.id}>
          <mesh geometry={lensElement(l.r, l.c, 0.004, q)} material={mats.lensGlass} renderOrder={2} />
          <mesh geometry={rim(l.r, 0.0022, q)} material={mats.coverRing} />
        </PartShell>
      ))}
    </>
  );
}

// ───────────────────────── interface cards ─────────────────────────

interface CardProps {
  q: Quality;
  textures: Partial<Record<CardKind, Texture>>;
  kinds: readonly CardKind[];
  edgeColor: string;
  /** Extra content inside the card group (the exercise card's looping figure). */
  figure?: ReactNode;
}

/** Builds the card's materials once and exposes them through `handle`. */
function useCard({ textures, kinds, edgeColor }: CardProps) {
  const mats = useMemo(() => {
    const body = new MeshStandardMaterial({ color: edgeColor, roughness: 0.8, metalness: 0, transparent: true, opacity: 0 });
    const faces = kinds.map(() => new MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false }));
    return { body, faces };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    mats.body.color.set(edgeColor);
    kinds.forEach((k, i) => {
      const t = textures[k] ?? null;
      if (mats.faces[i]!.map !== t) {
        mats.faces[i]!.map = t;
        mats.faces[i]!.needsUpdate = true;
      }
    });
  }, [mats, textures, kinds, edgeColor]);
  useLayoutEffect(() => () => disposeAll([mats.body, ...mats.faces]), [mats]);
  return mats;
}

function CardMesh(props: CardProps & { groupRef: MutableRefObject<Group | null>; mats: { body: MeshStandardMaterial; faces: MeshBasicMaterial[] } }) {
  const { q, groupRef, mats, figure } = props;
  return (
    <group ref={groupRef} visible={false}>
      <mesh geometry={slab(CARD.w, CARD.h, 0.04, CARD.d, 0.006, q)} material={mats.body} />
      {mats.faces.map((m, i) => (
        <mesh key={i} geometry={roundedPlane(CARD.w - 0.006, CARD.h - 0.006, 0.036, q)} material={m} position={[0, 0, CARD.d / 2 + 0.0012 + i * 0.0012]} renderOrder={3 + i} />
      ))}
      {figure}
    </group>
  );
}

interface CardPartProps extends PartProps {
  card: Omit<CardProps, 'q'>;
}

function CardPart({ reg, id, q, fade, card, children }: { reg: Registry; id: CardPartId; q: Quality; fade: Material[]; card: Omit<CardProps, 'q'>; children: ReactNode }) {
  const cardGroup = useRef<Group>(null);
  const cardMats = useCard({ ...card, q });
  return (
    <PartShell
      reg={reg}
      id={id}
      fade={fade}
      card={() => (cardGroup.current ? { group: cardGroup.current, body: cardMats.body, faces: cardMats.faces } : undefined)}
      outside={<CardMesh {...card} q={q} groupRef={cardGroup} mats={cardMats} />}
    >
      {children}
    </PartShell>
  );
}

export function BackPart({ reg, q, mats, card }: CardPartProps) {
  const f = useMemo(() => fadeCopies(mats, ['frosted', 'plateau', 'coverRing', 'coverGlass', 'flash'] as const), [mats]);
  useLayoutEffect(() => () => disposeAll(f), [f]);
  const [px, py] = PLATEAU_XY;
  const covers = LENS_COVERS;
  return (
    <CardPart reg={reg} id="back" q={q} fade={Object.values(f)} card={card}>
      <mesh geometry={slab(0.712, 1.492, 0.098, 0.008, 0.002, q)} material={f.frosted} />
      <mesh geometry={slab(0.33, 0.33, 0.085, 0.012, 0.003, q)} material={f.plateau} position={[px, py, -0.0095]} />
      {covers.map(([x, y], i) => (
        <group key={i} position={[x, y, -0.022]}>
          <mesh geometry={zCylinder(LENS_COVER_R, LENS_COVER_R, 0.014, false, q)} material={f.coverRing} />
          <mesh geometry={zCylinder(0.045, 0.045, 0.004, false, q)} material={f.coverGlass} position={[0, 0, -0.0075]} />
        </group>
      ))}
      {/* Flash and sensor dot on free plateau space, clear of the 0.056 lens covers. */}
      <mesh geometry={zCylinder(FLASH_R, FLASH_R, 0.004, false, q)} material={f.flash} position={[FLASH_XY[0], FLASH_XY[1], -0.0165]} />
      <mesh geometry={zCylinder(SENSOR_DOT_R, SENSOR_DOT_R, 0.004, false, q)} material={f.coverGlass} position={[SENSOR_DOT_XY[0], SENSOR_DOT_XY[1], -0.0165]} />
    </CardPart>
  );
}

export function BoardPart({ reg, q, mats, card }: CardPartProps) {
  const f = useMemo(() => fadeCopies(mats, ['pcb', 'pcbEdge', 'shield', 'connector', 'gold', 'chip'] as const), [mats]);
  useLayoutEffect(() => () => disposeAll(f), [f]);
  return (
    <CardPart reg={reg} id="board" q={q} fade={Object.values(f)} card={card}>
      <mesh geometry={slab(0.6, 0.58, 0.03, 0.008, 0.0015, q)} material={f.pcbEdge} />
      <mesh geometry={roundedPlane(0.592, 0.572, 0.027, q)} material={f.pcb} position={[0, 0, 0.0042]} />
      <mesh geometry={roundedPlane(0.592, 0.572, 0.027, q)} material={f.pcb} position={[0, 0, -0.0042]} rotation={FLIP} />
      <mesh geometry={box(0.2, 0.15, 0.022)} material={f.shield} position={[0.15, 0.13, -0.015]} />
      <mesh geometry={box(0.17, 0.12, 0.02)} material={f.shield} position={[0.14, -0.14, -0.014]} />
      <mesh geometry={box(0.14, 0.1, 0.012)} material={f.chip} position={[-0.12, -0.17, 0.01]} />
      <mesh geometry={box(0.1, 0.1, 0.01)} material={f.chip} position={[0.1, 0.1, 0.009]} />
      {[
        [-0.2, 0.21],
        [0.22, -0.02],
        [-0.22, -0.02],
      ].map(([x, y], i) => (
        <group key={i} position={[x!, y!, -0.01]}>
          <mesh geometry={box(0.09, 0.04, 0.012)} material={f.connector} />
          <mesh geometry={box(0.075, 0.01, 0.002)} material={f.gold} position={[0, 0, -0.007]} />
        </group>
      ))}
    </CardPart>
  );
}

export function BatteryPart({ reg, q, mats, card }: CardPartProps) {
  const f = useMemo(() => fadeCopies(mats, ['battery', 'batteryLabel', 'flex'] as const), [mats]);
  useLayoutEffect(() => () => disposeAll(f), [f]);
  return (
    <CardPart reg={reg} id="battery" q={q} fade={Object.values(f)} card={card}>
      <mesh geometry={slab(0.6, 0.76, 0.05, 0.042, 0.006, q)} material={f.battery} />
      <mesh geometry={roundedPlane(0.46, 0.3, 0.02, q)} material={f.batteryLabel} position={[0, 0.05, -0.0215]} rotation={FLIP} />
      <mesh geometry={box(0.12, 0.06, 0.004)} material={f.flex} position={[0.12, 0.4, 0]} />
    </CardPart>
  );
}

export function FlexPart({ reg, q, mats, card }: CardPartProps) {
  const f = useMemo(() => fadeCopies(mats, ['flex', 'connector', 'gold'] as const), [mats]);
  useLayoutEffect(() => () => disposeAll(f), [f]);
  return (
    <CardPart reg={reg} id="flex" q={q} fade={Object.values(f)} card={card}>
      <mesh geometry={box(0.07, 0.48, 0.003)} material={f.flex} position={[-0.12, -0.01, 0]} />
      <mesh geometry={box(0.3, 0.06, 0.003)} material={f.flex} position={[0.02, 0.22, 0]} />
      <mesh geometry={box(0.05, 0.2, 0.003)} material={f.flex} position={[0.15, 0.05, 0]} />
      {[
        [-0.12, -0.24],
        [0.16, 0.22],
        [0.15, -0.06],
      ].map(([x, y], i) => (
        <group key={i} position={[x!, y!, 0.006]}>
          <mesh geometry={box(0.1, 0.05, 0.012)} material={f.connector} />
          <mesh geometry={box(0.08, 0.012, 0.002)} material={f.gold} position={[0, 0, 0.007]} />
        </group>
      ))}
    </CardPart>
  );
}

export function SocPart({ reg, q, mats }: PartProps) {
  const f = useMemo(() => fadeCopies(mats, ['substrate', 'chipLid', 'gold'] as const), [mats]);
  useLayoutEffect(() => () => disposeAll(f), [f]);
  return (
    <PartShell reg={reg} id="soc" fade={Object.values(f)}>
      <mesh geometry={slab(0.15, 0.15, 0.01, 0.006, 0.001, q)} material={f.substrate} />
      <mesh geometry={slab(0.11, 0.11, 0.008, 0.008, 0.0015, q)} material={f.chipLid} position={[0, 0, -0.007]} />
      {[-0.06, 0.06].map((x) => (
        <mesh key={x} geometry={box(0.012, 0.024, 0.004)} material={f.gold} position={[x, -0.06, -0.004]} />
      ))}
    </PartShell>
  );
}
