// 2D pose rendering (owned by the ui-viz agent). See docs/DESIGN_SYSTEM.md §6.
export { drawPose, projectLandmarks, POSE_BONES } from './drawPose';
export { computeFit, projectPoint, unprojectPoint } from './geometry';
export type { FitTransform } from './geometry';
export { resolveThemeColors, DEFAULT_POSE_COLORS, POSE_COLOR_VARIABLES } from './themeColors';
export { PoseCanvas } from './PoseCanvas';
export type { PoseCanvasHandle, PoseCanvasProps } from './PoseCanvas';
export { PoseReplay } from './PoseReplay';
export type { PoseReplayKeyFrame, PoseReplayProps } from './PoseReplay';
export { REPLAY_SPEEDS, estimateFloorY } from './replayModel';
export type { ReplaySpeed } from './replayModel';
export type {
  AngleAnnotation,
  AnnotationTone,
  DrawPoseOptions,
  FitMode,
  GuideAnnotation,
  HighlightAnnotation,
  LabelAnnotation,
  LandmarkInput,
  LineAnnotation,
  PoseAnnotation,
  PoseRect,
  PoseThemeColors,
} from './types';
