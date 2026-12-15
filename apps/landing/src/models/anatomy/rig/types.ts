import type * as THREE from 'three';
import type { Sdf } from '../../mesh/sdf';
import type { ModelQuality } from '../../types';

export type Vec3 = readonly [number, number, number];

/** Surface look of an SDF part (bones use [bone, boneSection] for their polished cut faces). */
export type SurfaceRole = 'bone' | 'cartilage' | 'meniscus';

/** One cached SDF mesh placed in a bone frame. Geometry is authored in centimetres. */
export interface PartSpec {
  key: string;
  job: string;
  bone: string;
  role: SurfaceRole;
  /** Quality of the mesh job for each model quality (assemblies use coarse cartilage everywhere). */
  quality?: Partial<Record<ModelQuality, ModelQuality>>;
  /** Model qualities that render this part (default: all). Small details drop out on 'low'. */
  qualities?: readonly ModelQuality[];
}

/** Point attached to a bone, given in that bone's rest (unposed) frame, in centimetres. */
export interface BonePoint {
  bone: string;
  p: Vec3;
}

/**
 * Surface the ligament path is pushed out of (clearance = half thickness + `margin`). Mirrored bones
 * (left leg) need nothing special: bone matrices carry the mirror, so SDFs stay in the right-leg frame.
 */
export interface WrapSurface {
  bone: string;
  sdf: Sdf;
  margin?: number;
}

/** Fibrous band (ligament) or cord (tendon) between two bones, skinned on the CPU. */
export interface LigamentSpec {
  key: string;
  material: 'ligament' | 'tendon';
  /** Control points; each follows its own bone. The first and last are the attachments. */
  points: readonly BonePoint[];
  /** Bone of the start and end attachments (skinning weights blend between them). */
  boneA: string;
  boneB: string;
  /** Width (cm) at the start, middle and end. */
  width: readonly [number, number, number];
  /** Thickness (cm) at the middle; the ends thin to 70 %. */
  thickness: number;
  wrap?: readonly WrapSurface[];
  /** Fallback "outward" direction of the band where no wrap surface is near (rest rig frame). */
  up?: Vec3;
  /** Fibre twist from start to end in radians (cruciates). */
  twist?: number;
  /** Close the end with a flat cap (a tendon cut like the bones). */
  capEnd?: boolean;
  capStart?: boolean;
}

/** Motion-capture marker on a landmark (projected onto `sdf` in the bone frame at build time). */
export interface MarkerSpec {
  key: string;
  bone: string;
  /** Landmark guess near the surface (bone frame, cm). */
  p: Vec3;
  sdf: Sdf;
  /** Optional outward direction override (bone frame). */
  dir?: Vec3;
}

export type BoneMatrices = Map<string, THREE.Matrix4>;
