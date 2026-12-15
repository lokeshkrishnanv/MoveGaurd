/**
 * Materials for the procedural phone. One set per canvas (created for its quality level, disposed on
 * unmount). Parts that fade (cards, processing module) clone what they need so opacity stays per part.
 */
import { Material, MeshPhysicalMaterial, MeshStandardMaterial, type MeshPhysicalMaterialParameters, type Texture } from 'three';
import type { Quality } from './geometry';

const STANDARD_KEYS = ['color', 'roughness', 'metalness', 'transparent', 'opacity', 'depthWrite', 'emissive', 'emissiveIntensity', 'map', 'emissiveMap'] as const;

function physical(high: boolean, o: MeshPhysicalMaterialParameters): MeshStandardMaterial {
  if (high) return new MeshPhysicalMaterial(o);
  const s: Record<string, unknown> = {};
  for (const k of STANDARD_KEYS) if (o[k] !== undefined) s[k] = o[k];
  return new MeshStandardMaterial(s);
}

export interface DeviceTextures {
  display: Texture;
  bayer: Texture;
  pcb: Texture;
}

export function createDeviceMaterials(q: Quality, tex: DeviceTextures) {
  const high = q === 'high';
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial(o);
  return {
    aluminium: physical(high, { color: '#b8b2a7', metalness: 1, roughness: 0.27, clearcoat: 0.35, clearcoatRoughness: 0.25 }),
    midplate: std({ color: '#86837d', metalness: 1, roughness: 0.42 }),
    band: std({ color: '#d6d0c4', roughness: 0.55 }),
    blackGlass: physical(high, { color: '#08080b', roughness: 0.07, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }),
    screen: std({ color: '#000000', emissive: '#ffffff', emissiveMap: tex.display, emissiveIntensity: 0.92, roughness: 0.22, metalness: 0 }),
    island: std({ color: '#020203', roughness: 0.3 }),
    frosted: physical(high, { color: '#d2cbbf', roughness: 0.46, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.35 }),
    plateau: physical(high, { color: '#cbc4b8', roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }),
    coverRing: std({ color: '#9b968d', metalness: 1, roughness: 0.3 }),
    coverGlass: physical(high, { color: '#0b0b12', roughness: 0.05, metalness: 0.2, clearcoat: 1, iridescence: high ? 0.65 : 0, iridescenceIOR: 1.8 }),
    flash: std({ color: '#efe6cf', emissive: '#3d3729', roughness: 0.35 }),
    pcb: std({ color: '#ffffff', map: tex.pcb, roughness: 0.55, metalness: 0.15 }),
    pcbEdge: std({ color: '#1c2a2f', roughness: 0.6 }),
    shield: std({ color: '#c9cbce', metalness: 1, roughness: 0.34 }),
    chip: std({ color: '#1f2023', roughness: 0.4, metalness: 0.2 }),
    chipLid: std({ color: '#a9acb2', metalness: 1, roughness: 0.26 }),
    substrate: std({ color: '#2c4a3e', roughness: 0.5 }),
    connector: std({ color: '#151517', roughness: 0.5 }),
    gold: std({ color: '#c9a24a', metalness: 1, roughness: 0.3 }),
    battery: std({ color: '#2b2b2f', roughness: 0.55, metalness: 0.1 }),
    batteryLabel: std({ color: '#d5d0c6', roughness: 0.7 }),
    flex: std({ color: '#b5721f', roughness: 0.42, metalness: 0.1 }),
    sensorBase: std({ color: '#3a393e', roughness: 0.5 }),
    sensorFrame: std({ color: '#b89a52', metalness: 1, roughness: 0.35 }),
    sensorActive: std({ color: '#ffffff', map: tex.bayer, emissive: '#ffffff', emissiveMap: tex.bayer, emissiveIntensity: 0, roughness: 0.25, metalness: 0.3 }),
    barrel: std({ color: '#1c1c20', metalness: 0.6, roughness: 0.35 }),
    housing: std({ color: '#29292d', roughness: 0.6, metalness: 0.2 }),
    aperture: std({ color: '#050507', roughness: 0.2 }),
    lensGlass: physical(high, { color: '#e2ebf3', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.45, depthWrite: false, clearcoat: 1, iridescence: high ? 1 : 0, iridescenceIOR: 1.6 }),
  };
}

export type DeviceMaterials = ReturnType<typeof createDeviceMaterials>;

/** Independent transparent copies for a part that fades. */
export function fadeCopies<K extends keyof DeviceMaterials>(mats: DeviceMaterials, keys: readonly K[]): Pick<DeviceMaterials, K> {
  const out = {} as Pick<DeviceMaterials, K>;
  for (const k of keys) {
    const m = mats[k].clone() as DeviceMaterials[K];
    m.transparent = true;
    out[k] = m;
  }
  return out;
}

export function disposeAll(set: Record<string, Material> | Material[]): void {
  for (const m of Object.values(set)) m.dispose();
}
