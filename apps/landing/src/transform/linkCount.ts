/**
 * Number of stage-4 link hairlines (phone to card) drawn by the label overlay. Kept in its own tiny
 * module so the section shell can render the SVG slots without pulling the lazy 3D chunk into the
 * main bundle. three/overlay.test.ts checks that it matches the overlay's link table.
 */
export const LINK_COUNT_STATIC = 4;
