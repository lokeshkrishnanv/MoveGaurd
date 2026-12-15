/**
 * Registry of every SDF mesh used by the models. Pure TypeScript (no three, no DOM): imported by the
 * mesher worker and by the synchronous main-thread fallback, and runnable in Node tests.
 */
import type { ModelQuality } from '../types';
import type { Sdf } from './sdf';
import { bakeOcclusion } from './ao';
import { splitSections, type CutSpec, type SectionedMesh } from './sections';
import { surfaceNets, type SurfaceNetsStats } from './surfaceNets';
import { KNEE_JOBS } from '../anatomy/bones/kneeJobs';
import { LIMB_JOBS } from '../anatomy/bones/limbJobs';

export interface MeshJobSpec {
  sdf: Sdf;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  /** Cell size per quality, in the SDF's units. */
  cell: Readonly<Record<ModelQuality, number>>;
  cuts?: readonly CutSpec[];
  /** Neighbouring surfaces (same frame, rest pose) that darken this mesh's baked occlusion. */
  occluder?: Sdf;
  /** Occlusion sampling scale (SDF units, default 1 = centimetre-sized creases). */
  aoScale?: number;
}

export const MESH_JOBS: Readonly<Record<string, MeshJobSpec>> = { ...KNEE_JOBS, ...LIMB_JOBS };

export type MeshJobId = keyof typeof MESH_JOBS & string;

export interface MeshJobResult extends SectionedMesh {
  /** Baked ambient occlusion per vertex (0 open .. 1 occluded). */
  occlusion: Float32Array;
  id: string;
  quality: ModelQuality;
  /** Generation time in milliseconds (mesher + sections + occlusion). */
  ms: number;
  triangles: number;
  nodes: number;
  evaluated: number;
}

export function meshJobKey(id: string, quality: ModelQuality): string {
  return `${id}@${quality}`;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function runMeshJob(id: string, quality: ModelQuality): MeshJobResult {
  const spec = MESH_JOBS[id];
  if (!spec) throw new Error(`Unknown mesh job: ${id}`);
  const t0 = now();
  const cell = spec.cell[quality];
  const stats: SurfaceNetsStats = { nodes: 0, evaluated: 0 };
  const mesh = surfaceNets(spec.sdf, spec.min, spec.max, cell, {}, stats);
  const sectioned = splitSections(mesh, spec.cuts ?? [], cell);
  const occlusion = bakeOcclusion(sectioned.positions, sectioned.normals, spec.sdf, spec.occluder, spec.aoScale ?? 1);
  return {
    ...sectioned,
    occlusion,
    id,
    quality,
    ms: now() - t0,
    triangles: sectioned.indices.length / 3,
    nodes: stats.nodes,
    evaluated: stats.evaluated,
  };
}
