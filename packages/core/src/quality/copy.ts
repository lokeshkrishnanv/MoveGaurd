/**
 * Plain-language copy for the quality gate (DESIGN_SYSTEM §8: calm, specific, sentence case, no em dashes).
 * Direction words are from the user's point of view. In RAW camera-frame coordinates the camera faces the
 * person, so moving toward +x means moving to the person's own LEFT (front or rear camera alike). The
 * `mirrored` preview flag only changes how overlays are drawn, never these instructions.
 */
import type { BodyRegion, CameraView } from '../types';

const REGION_ORDER: readonly BodyRegion[] = ['head', 'shoulders', 'arms', 'hips', 'knees', 'ankles', 'feet'];

export function sortRegions(regions: Iterable<BodyRegion>): BodyRegion[] {
  const set = new Set(regions);
  return REGION_ORDER.filter((r) => set.has(r));
}

/** "Head", "Ankles and feet", "Knees, ankles and feet" */
export function regionList(regions: readonly BodyRegion[]): string {
  const words = regions.map((r) => r as string);
  if (words.length === 0) return 'Your body';
  const text = words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]!}`;
  return text[0]!.toUpperCase() + text.slice(1);
}

export const regionVerb = (regions: readonly BodyRegion[]): 'is' | 'are' =>
  regions.length === 1 && regions[0] === 'head' ? 'is' : 'are';

/**
 * Phrase for moving the body toward raw image +x (`dir` = 1) or −x (`dir` = −1).
 * Frontal: +x is the person's left. Side-on: +x is forward when the person faces +x (`facing` = 1).
 */
export function moveToward(dir: 1 | -1, view: CameraView | 'ambiguous', facing: -1 | 0 | 1): string {
  if (view === 'sagittal') {
    if (facing === 0) return 'Move toward the middle of the frame';
    return dir === facing ? 'Move a little forward' : 'Move a little back';
  }
  return dir === 1 ? 'Move a little to your left' : 'Move a little to your right';
}

export const COPY = {
  pending: 'Checking',
  person_present: {
    pending: 'Looking for you',
    pass: 'Person detected',
    fail: "We can't see anyone yet",
    fix: 'Step into the frame.',
  },
  full_body: {
    pass: 'Whole body is in view',
    armsWarn: 'Arms are partly out of frame',
    armsFix: 'That is fine for this assessment. Step back a little if you want your arms in view.',
    tooBigFix: 'Step back about one step so your whole body is in the frame.',
    tooBigFixSide: 'Move the camera about one step further away so your whole body is in the frame.',
  },
  distance: {
    pass: 'Distance looks good',
    tooClose: "You're too close to the camera",
    tooCloseFix: 'Step back about one step.',
    tooCloseFixSide: 'Move the camera about one step further away.',
    tooFar: "You're too far from the camera",
    tooFarFix: 'Come about one step closer.',
    tooFarFixSide: 'Move the camera about one step closer.',
  },
  view_angle: {
    passFrontal: 'Facing the camera',
    passSide: 'Side-on to the camera',
    sideOn: "You're side-on to the camera",
    facing: "You're facing the camera",
    angled: "You're turned at an angle",
    faceFix: 'Face the camera directly.',
    sideFix: 'Turn side-on to the camera.',
    tooLow: 'The camera is too low',
    tooHigh: 'The camera is too high',
    heightFix: 'Place the camera at about hip height.',
  },
  framing: {
    pass: "You're in the middle of the frame",
    offCentre: "You're off to one side",
    tilted: 'The camera is tilted',
    tiltedFix: 'Level the camera so the picture is straight.',
  },
  lighting: {
    pending: 'Checking the lighting',
    pass: 'Lighting looks good',
    dark: "It's too dark",
    darkFix: 'Turn on a light or face a window.',
    bright: 'The picture is too bright',
    brightFix: 'Move out of direct sunlight or turn the light away from the camera.',
    flat: 'The picture has very little contrast',
    flatFix: 'Add more light to the room and avoid pointing the camera at a bright window or a blank wall.',
    backlit: 'Strong light behind you',
    backlitFix: 'Turn so the light is in front of you.',
  },
  occlusion: {
    pass: 'Legs are clearly visible',
    legs: 'Something is blocking your legs',
    legsFix: 'Clear the space or adjust loose clothing.',
    body: 'Part of your body is hidden',
    bodyFix: 'Clear the space around you or adjust loose clothing.',
  },
  stability: {
    pass: 'Holding steady',
    notChecked: 'Not checked while moving',
    fail: 'Movement detected',
    fix: 'Hold still for a moment.',
    severe: 'Too much movement to start',
    severeFix: 'Stand still in the starting position for a moment. If you already are, add more light so tracking can settle.',
  },
  camera_motion: {
    pending: 'Checking that the camera is steady',
    unavailable: 'Camera movement is not being checked',
    pass: 'Camera is steady',
    fail: 'The camera seems to be moving',
    fix: 'Rest the camera on a stable surface.',
    severe: 'The camera is moving too much to start',
    severeFix: 'Rest the camera on a stable surface. Recording starts once the picture is steady.',
  },
} as const;
