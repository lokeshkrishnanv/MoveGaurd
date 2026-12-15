/**
 * Live skeleton drawn over the camera preview. It fills its positioned parent and fits the camera frame with
 * `contain`, exactly like the <video object-fit: contain> underneath, so joints line up with the picture.
 * Draw imperatively (once per camera frame) through the ref; React never re-renders per frame.
 */
import { PoseCanvas, type PoseCanvasHandle } from '@moveguard/ui';
import type { Ref } from 'react';

export interface SkeletonOverlayProps {
  video: { width: number; height: number };
  /** mirror like the preview (user-facing cameras); landmarks stay raw-frame coordinates */
  mirrored: boolean;
  ref?: Ref<PoseCanvasHandle>;
  className?: string;
}

export default function SkeletonOverlay({ video, mirrored, ref, className }: SkeletonOverlayProps) {
  return (
    <PoseCanvas
      ref={ref}
      video={{ width: video.width || 1280, height: video.height || 720, mirrored }}
      mirrored={mirrored}
      layout="fill"
      fit="contain"
      sideColoring
      label="Live body tracking overlay: your detected joints and limbs"
      className={className}
    />
  );
}
