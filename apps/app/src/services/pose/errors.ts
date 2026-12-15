/** Pose engine load failures mapped to honest, actionable states. */
import { ModelFetchError } from './model';

export type PoseLoadErrorKind = 'offline' | 'network' | 'wasm_unsupported' | 'webgl_unsupported' | 'init' | 'detect';

export class PoseLoadError extends Error {
  constructor(
    public readonly kind: PoseLoadErrorKind,
    public readonly detail: string,
  ) {
    super(detail || kind);
    this.name = 'PoseLoadError';
  }
}

export function toPoseLoadError(err: unknown, phase: 'fetch' | 'init' | 'detect'): PoseLoadError {
  if (err instanceof PoseLoadError) return err;
  const detail = (err instanceof Error ? err.message : String(err ?? '')).slice(0, 300);
  if (err instanceof ModelFetchError) return new PoseLoadError(err.status === null && err.offline ? 'offline' : 'network', detail);
  if (/WebGL|webgl/.test(detail)) return new PoseLoadError('webgl_unsupported', detail);
  if (/WebAssembly|wasm/i.test(detail) && /not (defined|supported)|CompileError/i.test(detail)) {
    return new PoseLoadError('wasm_unsupported', detail);
  }
  return new PoseLoadError(phase === 'detect' ? 'detect' : phase === 'fetch' ? 'network' : 'init', detail);
}

export interface PoseErrorCopy {
  title: string;
  body: string;
  retry: boolean;
}

export function poseErrorCopy(kind: PoseLoadErrorKind): PoseErrorCopy {
  switch (kind) {
    case 'offline':
      return {
        title: 'You are offline',
        body: 'The movement model has not been downloaded on this device yet. Connect to the internet and try again. After the first download it also works offline.',
        retry: true,
      };
    case 'network':
      return {
        title: 'The movement model could not be downloaded',
        body: 'Check your internet connection and try again.',
        retry: true,
      };
    case 'wasm_unsupported':
      return {
        title: 'This browser cannot run the movement model',
        body: 'Pose tracking needs WebAssembly, which is not available here. Use a recent version of Chrome, Edge, Firefox or Safari.',
        retry: false,
      };
    case 'webgl_unsupported':
      return {
        title: 'This browser cannot run the movement model',
        body: 'Pose tracking needs WebGL. Turn on hardware acceleration in your browser settings, or use a recent version of Chrome, Edge, Firefox or Safari.',
        retry: true,
      };
    case 'detect':
      return {
        title: 'Tracking stopped unexpectedly',
        body: 'The movement model hit an error while tracking. Try again; your completed reps are kept.',
        retry: true,
      };
    default:
      return {
        title: 'The movement model could not start',
        body: 'Something went wrong while preparing pose tracking. Try again, or try the lighter model.',
        retry: true,
      };
  }
}
