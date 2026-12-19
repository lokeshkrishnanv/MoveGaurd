/**
 * How to stand, drawn on the camera picture: a dashed figure inside the framing zone (same camera-frame units and
 * `meet` fit as FramingGuide), facing the camera with feet about shoulder-width apart for frontal protocols, or
 * side-on for running. The text label below the picture carries the meaning; the figure is decorative.
 */
import type { CameraView } from '@moveguard/core';
import { CheckIcon } from '@moveguard/ui';

/** Instruction and confirmation for the camera view (shown with an icon, never by colour alone). */
export function bodyPositionText(view: CameraView, ok: boolean): string {
  if (view === 'sagittal') return ok ? 'Side-on to the camera' : 'Stand side-on to the camera';
  return ok ? 'Facing the camera' : 'Face the camera, feet about shoulder-width apart';
}

export function BodyPositionGuide({ width, height, view }: { width: number; height: number; view: CameraView }) {
  const W = width > 0 ? width : 1280;
  const H = height > 0 ? height : 720;
  // Same zone as FramingGuide: 86 % of the height, starting at 7 %.
  const zoneH = H * 0.86;
  const top = H * 0.07;
  const cx = W / 2;
  const at = (fx: number, fy: number): string => `${cx + fx * zoneH} ${top + fy * zoneH}`;
  const headR = zoneH * 0.065;
  const head = { x: cx, y: top + 0.104 * zoneH };

  const path =
    view === 'sagittal'
      ? [
          // torso, near arm swinging slightly forward, legs in a light running stride, feet pointing forward
          `M${at(0, 0.18)}L${at(0, 0.5)}`,
          `M${at(0, 0.22)}L${at(0.05, 0.36)}L${at(0.09, 0.47)}`,
          `M${at(0, 0.5)}L${at(0.05, 0.72)}L${at(0.02, 0.95)}L${at(0.08, 0.95)}`,
          `M${at(0, 0.5)}L${at(-0.04, 0.72)}L${at(-0.07, 0.93)}L${at(-0.02, 0.95)}`,
        ]
      : [
          // shoulders, torso, arms slightly away from the body, legs with feet about shoulder-width apart
          `M${at(-0.11, 0.21)}L${at(0.11, 0.21)}`,
          `M${at(0, 0.18)}L${at(0, 0.5)}`,
          `M${at(-0.06, 0.5)}L${at(0.06, 0.5)}`,
          `M${at(-0.11, 0.21)}L${at(-0.14, 0.35)}L${at(-0.15, 0.48)}`,
          `M${at(0.11, 0.21)}L${at(0.14, 0.35)}L${at(0.15, 0.48)}`,
          `M${at(-0.06, 0.5)}L${at(-0.08, 0.73)}L${at(-0.1, 0.95)}`,
          `M${at(0.06, 0.5)}L${at(0.08, 0.73)}L${at(0.1, 0.95)}`,
        ];

  return (
    <svg className="cap-guide cap-pose" data-view={view} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <circle className="cap-pose__figure" cx={head.x} cy={head.y} r={headR} />
      {view === 'sagittal' && <path className="cap-pose__figure" d={`M${head.x + headR} ${head.y}l${headR * 0.5} ${headR * 0.15}`} />}
      <path className="cap-pose__figure" d={path.join('')} />
    </svg>
  );
}

/** The visible label under the picture: what to do, or a check once the camera angle check passes. */
export function BodyPositionLabel({ view, ok }: { view: CameraView; ok: boolean }) {
  return (
    <p className={`cap-pose-label${ok ? ' cap-pose-label--ok' : ''}`}>
      {ok && (
        <span className="cap-inline-icon" aria-hidden="true">
          <CheckIcon size={16} />
        </span>
      )}
      {bodyPositionText(view, ok)}
    </p>
  );
}
