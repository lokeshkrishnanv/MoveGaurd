import { describe, expect, it } from 'vitest';
import { FLASH_R, FLASH_XY, LENS_COVERS, LENS_COVER_R, PLATEAU_HALF, PLATEAU_XY, SENSOR_DOT_R, SENSOR_DOT_XY } from './plateau';

describe('camera plateau', () => {
  const details = [
    { name: 'flash', xy: FLASH_XY, r: FLASH_R },
    { name: 'sensor dot', xy: SENSOR_DOT_XY, r: SENSOR_DOT_R },
  ];

  it('shows the flash and the sensor dot: neither is buried under a lens cover', () => {
    for (const d of details)
      for (const c of LENS_COVERS) expect(Math.hypot(d.xy[0] - c[0], d.xy[1] - c[1]), d.name).toBeGreaterThan(LENS_COVER_R + d.r + 0.005);
  });

  it('keeps every detail on the plateau', () => {
    for (const d of [...details, ...LENS_COVERS.map((xy) => ({ name: 'cover', xy, r: LENS_COVER_R }))])
      for (const axis of [0, 1] as const) expect(Math.abs(d.xy[axis] - PLATEAU_XY[axis]) + d.r, d.name).toBeLessThanOrEqual(PLATEAU_HALF);
  });
});
