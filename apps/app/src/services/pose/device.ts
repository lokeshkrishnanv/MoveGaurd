/** Device capability checks for the pose engine (model choice, delegate choice, browser support). */

export type PoseModelVariant = 'full' | 'lite';

const MODEL_PREF_KEY = 'mg-pose-model';

interface NavigatorHints {
  hardwareConcurrency?: number;
  /** Chromium only, coarse GiB; missing from TS lib.dom */
  deviceMemory?: number;
}

/** Low-end hint: ≤ 4 logical cores or ≤ 4 GiB memory (when the browser reports it). */
export function isLowEndDevice(nav: NavigatorHints | undefined = globalThis.navigator as NavigatorHints | undefined): boolean {
  if (!nav) return false;
  const cores = nav.hardwareConcurrency;
  const memory = nav.deviceMemory;
  return (typeof cores === 'number' && cores > 0 && cores <= 4) || (typeof memory === 'number' && memory > 0 && memory <= 4);
}

/** The user's explicit choice (Settings on the camera screen) wins over the device hint. */
export function preferredModel(): PoseModelVariant {
  try {
    const stored = globalThis.localStorage?.getItem(MODEL_PREF_KEY);
    if (stored === 'lite' || stored === 'full') return stored;
  } catch {
    /* storage unavailable */
  }
  return isLowEndDevice() ? 'lite' : 'full';
}

export function storeModelPreference(variant: PoseModelVariant): void {
  try {
    globalThis.localStorage?.setItem(MODEL_PREF_KEY, variant);
  } catch {
    /* storage unavailable: the choice applies to this visit only */
  }
}

export function webAssemblySupported(): boolean {
  return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
}

/** WebGL is required even for the CPU delegate (frames are uploaded as textures). */
export function webglSupported(): boolean {
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
      if (gl) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return true;
      }
    }
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Software WebGL (SwiftShader, llvmpipe): the GPU delegate is slower than CPU there. */
export function isSoftwareRenderer(): boolean {
  try {
    if (typeof OffscreenCanvas === 'undefined') return false;
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch {
    return true;
  }
}
