/**
 * Layout of the camera plateau on the phone's back glass (device-local x, y; the plateau is 0.33 square):
 * three lens covers, the flash and the ambient-light sensor dot, each on free plateau space.
 */
import { CAMERA_XY } from '../scene/sceneAt';

/** Plateau centre; the three lens covers sit around it. */
export const PLATEAU_XY = [CAMERA_XY[0] - 0.065, CAMERA_XY[1] - 0.07] as const;
/** Half the plateau's side. */
export const PLATEAU_HALF = 0.165;
/** Lens cover centres (radius LENS_COVER_R). */
export const LENS_COVERS: readonly (readonly [number, number])[] = [
  [CAMERA_XY[0], CAMERA_XY[1]],
  [CAMERA_XY[0], CAMERA_XY[1] - 0.14],
  [CAMERA_XY[0] - 0.135, CAMERA_XY[1] - 0.07],
];
export const LENS_COVER_R = 0.056;
/** Flash (radius FLASH_R) and ambient-light sensor dot (radius SENSOR_DOT_R). */
export const FLASH_XY = [PLATEAU_XY[0] + 0.12, PLATEAU_XY[1]] as const;
export const FLASH_R = 0.02;
export const SENSOR_DOT_XY = [PLATEAU_XY[0] - 0.07, PLATEAU_XY[1] + 0.12] as const;
export const SENSOR_DOT_R = 0.015;
