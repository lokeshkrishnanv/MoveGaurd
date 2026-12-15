/** Test-only helpers (not exported from the package): a synthetic standing pose and a recording 2D context. */
import { packLandmarks, type Landmark } from '@moveguard/core';

/** Frontal standing pose in normalised image coordinates (the person's left appears on the image's right). */
export function standingPose(options: { visibility?: number; dx?: number; dy?: number } = {}): Landmark[] {
  const v = options.visibility ?? 0.99;
  const cx = 0.5 + (options.dx ?? 0);
  const dy = options.dy ?? 0;
  const head = 0.16;
  const wrist = 0.54;
  const pts: [number, number][] = [
    [cx, head],
    [cx + 0.012, head - 0.012],
    [cx + 0.02, head - 0.013],
    [cx + 0.028, head - 0.012],
    [cx - 0.012, head - 0.012],
    [cx - 0.02, head - 0.013],
    [cx - 0.028, head - 0.012],
    [cx + 0.04, head - 0.005],
    [cx - 0.04, head - 0.005],
    [cx + 0.015, head + 0.02],
    [cx - 0.015, head + 0.02],
    [cx + 0.09, 0.28],
    [cx - 0.09, 0.28],
    [cx + 0.11, 0.42],
    [cx - 0.11, 0.42],
    [cx + 0.12, wrist],
    [cx - 0.12, wrist],
    [cx + 0.125, wrist + 0.03],
    [cx - 0.125, wrist + 0.03],
    [cx + 0.115, wrist + 0.035],
    [cx - 0.115, wrist + 0.035],
    [cx + 0.11, wrist + 0.02],
    [cx - 0.11, wrist + 0.02],
    [cx + 0.06, 0.55],
    [cx - 0.06, 0.55],
    [cx + 0.065, 0.73],
    [cx - 0.065, 0.73],
    [cx + 0.065, 0.9],
    [cx - 0.065, 0.9],
    [cx + 0.06, 0.92],
    [cx - 0.06, 0.92],
    [cx + 0.08, 0.93],
    [cx - 0.08, 0.93],
  ];
  return pts.map(([x, y]) => ({ x, y: y + dy, z: 0, visibility: v }));
}

export function standingPoseFlat(options?: Parameters<typeof standingPose>[0]): number[] {
  return packLandmarks(standingPose(options));
}

export interface RecordedCall {
  name: string;
  args: unknown[];
  /** context state when the call happened */
  state: Record<string, unknown>;
}

/** A CanvasRenderingContext2D stand-in that records every method call and property assignment. */
export function createRecordingContext(): { ctx: CanvasRenderingContext2D; calls: RecordedCall[]; methods: (name: string) => RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const state: Record<string, unknown> = {};
  const stack: Record<string, unknown>[] = [];
  const target = {} as Record<string, unknown>;
  const proxy = new Proxy(target, {
    get(_t, prop: string) {
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 7 });
      if (prop === 'save') {
        return () => {
          stack.push({ ...state });
          calls.push({ name: 'save', args: [], state: { ...state } });
        };
      }
      if (prop === 'restore') {
        return () => {
          const prev = stack.pop();
          if (prev) {
            for (const k of Object.keys(state)) delete state[k];
            Object.assign(state, prev);
          }
          calls.push({ name: 'restore', args: [], state: { ...state } });
        };
      }
      if (prop === 'setLineDash') {
        return (dash: number[]) => {
          state.lineDash = [...dash];
          calls.push({ name: 'setLineDash', args: [dash], state: { ...state } });
        };
      }
      if (prop in state) return state[prop];
      return (...args: unknown[]) => {
        calls.push({ name: prop, args, state: { ...state } });
      };
    },
    set(_t, prop: string, value: unknown) {
      state[prop] = value;
      return true;
    },
  });
  return {
    ctx: proxy as unknown as CanvasRenderingContext2D,
    calls,
    methods: (name: string) => calls.filter((c) => c.name === name),
  };
}
