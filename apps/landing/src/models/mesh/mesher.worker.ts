/**
 * Mesher worker: runs registered SDF mesh jobs off the main thread and transfers the buffers back.
 * Message in: { reqId, id, quality }. Message out: { reqId, result } or { reqId, error }.
 */
import type { ModelQuality } from '../types';
import { runMeshJob } from './jobs';

interface MeshRequest {
  reqId: number;
  id: string;
  quality: ModelQuality;
}

self.onmessage = (event: MessageEvent<MeshRequest>) => {
  const { reqId, id, quality } = event.data;
  try {
    const result = runMeshJob(id, quality);
    self.postMessage(
      { reqId, result },
      { transfer: [result.positions.buffer, result.normals.buffer, result.indices.buffer, result.section.buffer, result.occlusion.buffer] },
    );
  } catch (err) {
    self.postMessage({ reqId, error: err instanceof Error ? err.message : String(err) });
  }
};
