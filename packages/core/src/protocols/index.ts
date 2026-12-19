/** Assessment protocol definitions shown to users and used by capture + analysis (protocol version "p1"). */
import type { AssessmentProtocol, AssessmentType, CueId } from '../types';

export const ASSESSMENT_TYPES: readonly AssessmentType[] = ['jump_landing', 'squat', 'single_leg_squat', 'running'];

/** Protocol version recorded with every session; a mismatch on resume forces a fresh start. */
export const PROTOCOL_VERSION = 'p1';

const repCues = (n: number): CueId[] => Array.from({ length: n }, (_, i) => `rep_${i + 1}`);

/** Cues every assessment may play (setup guidance, countdown, interruptions, completion). */
const COMMON_CUES: CueId[] = [
  'step_into_frame',
  'step_back',
  'come_closer',
  'move_left',
  'move_right',
  'show_feet',
  'camera_hip_height',
  'level_camera',
  'more_light',
  'light_behind',
  'clear_legs',
  'steady_camera',
  'hold_still',
  'countdown',
  'tracking_lost',
  'camera_unavailable',
  'assessment_paused',
  'assessment_resumed',
  'stop_if_pain',
  'assessment_complete',
];

const CAMERA_STABLE = 'Rest the camera on a stable surface such as a shelf or tripod; do not hold it.';
const WHOLE_BODY = 'Make sure your whole body, from head to feet, stays in the frame the whole time.';
const SKIP_IF_PAIN = 'Skip this assessment if you have current pain or a recent lower-limb injury.';
const STOP_IF_PAIN = 'Stop straight away if you feel pain.';

const PROTOCOLS: Readonly<Record<AssessmentType, AssessmentProtocol>> = {
  jump_landing: {
    type: 'jump_landing',
    version: PROTOCOL_VERSION,
    title: 'Jump landing assessment',
    shortTitle: 'Jump landing',
    summary:
      'Three landings from a low box, or three jumps in place, recorded from the front. It looks at how your knees line up and how softly you land.',
    measures: [
      'How far each knee moves inward as you land',
      'How much your knees bend to absorb the landing',
      'How quickly you settle after landing',
      'Trunk lean and differences between your left and right sides',
    ],
    cameraSetup: {
      view: 'frontal',
      distanceMeters: [2.5, 3.5],
      heightLabel: 'About hip height',
      instructions: [
        'Place the camera 2.5 to 3.5 metres in front of where you will land, at about hip height.',
        CAMERA_STABLE,
        WHOLE_BODY,
        'Face the camera directly.',
      ],
      secondViewNote:
        'Knee alignment and left-right differences on landing are best seen from the front, which is how this assessment is recorded. Forward trunk lean needs a side view, so it is not measured.',
    },
    movementInstructions: [
      'Stand on a stable box 20 to 30 cm high, facing the camera.',
      'Step off the box (do not jump up), land on both feet and hold the landing for two seconds.',
      'Step back onto the box and repeat until three landings are recorded.',
      'No box? Do a countermovement jump instead: dip, jump straight up, land in the same spot and hold the landing for two seconds before the next jump.',
    ],
    requiredReps: 3,
    maxDurationSec: 60,
    approxDurationMin: 2,
    safety: [
      'Use a stable box or step on a non-slip surface.',
      'Clear the space around you.',
      'Wear suitable footwear.',
      SKIP_IF_PAIN,
      STOP_IF_PAIN,
    ],
    liveCues: [...COMMON_CUES, 'softer_landing', 'knees_aligned', 'nice_landing', 'more_consistent', ...repCues(3), 'last_rep'],
    equipment: ['A sturdy box or step 20 to 30 cm high (optional: you can jump in place instead)', 'A phone or laptop camera'],
  },
  squat: {
    type: 'squat',
    version: PROTOCOL_VERSION,
    title: 'Bodyweight squat assessment',
    shortTitle: 'Squat',
    summary:
      'Eight bodyweight squats at a controlled pace, recorded from the front. It looks at knee alignment, depth, trunk lean and how consistent your reps are.',
    measures: [
      'How your knees line up as you squat',
      'Squat depth and knee bend',
      'Sideways trunk lean and weight shift',
      'How consistent your reps are and whether your form changes over the set',
    ],
    cameraSetup: {
      view: 'frontal',
      distanceMeters: [2.5, 3.5],
      heightLabel: 'About hip height',
      instructions: [
        'Place the camera 2.5 to 3.5 metres in front of you, at about hip height.',
        CAMERA_STABLE,
        WHOLE_BODY,
        'Face the camera directly.',
      ],
      secondViewNote:
        'Forward trunk lean can only be measured from the side. This version records the squat from the front only, so forward lean is marked not measured.',
    },
    movementInstructions: [
      'Stand facing the camera with your feet about shoulder-width apart.',
      'Squat down at a steady, controlled pace as low as is comfortable, then stand back up.',
      'Keep your heels on the floor throughout.',
      'Do eight squats. The counter on screen shows your progress.',
    ],
    requiredReps: 8,
    maxDurationSec: 60,
    approxDurationMin: 2,
    safety: [
      'Clear the space around you.',
      'Place a sturdy chair behind you if you are unsure of your balance.',
      SKIP_IF_PAIN,
      STOP_IF_PAIN,
    ],
    liveCues: [...COMMON_CUES, 'knees_aligned', 'controlled_movement', 'trunk_steady', 'good_rep', 'more_consistent', ...repCues(8), 'last_rep'],
    equipment: ['No equipment needed, just a phone or laptop camera'],
  },
  single_leg_squat: {
    type: 'single_leg_squat',
    version: PROTOCOL_VERSION,
    title: 'Single-leg squat assessment',
    shortTitle: 'Single-leg squat',
    summary:
      'Five slow single-leg squats on each leg, recorded from the front, with a support close by. It looks at knee alignment, pelvic control and balance.',
    measures: [
      'How the knee of your standing leg lines up',
      'Pelvic drop on the side of your lifted leg',
      'Squat depth and sideways trunk lean',
      'Differences between your left and right legs',
    ],
    cameraSetup: {
      view: 'frontal',
      distanceMeters: [2.5, 3.5],
      heightLabel: 'About hip height',
      instructions: [
        'Place the camera 2.5 to 3.5 metres in front of you, at about hip height.',
        CAMERA_STABLE,
        WHOLE_BODY,
        'Face the camera directly.',
      ],
      secondViewNote:
        'Hip drop and knee alignment are best seen from the front, which is how this assessment is recorded. Forward trunk lean needs a side view, so it is not measured.',
    },
    movementInstructions: [
      'Stand facing the camera next to a wall or sturdy chair you can touch for balance.',
      'Lift one foot slightly off the floor, slowly bend your standing knee as far as is comfortable, then stand back up.',
      'Do five on one leg, then switch and do five on the other.',
      'Use the support lightly if you lose balance; it is fine to touch down and carry on.',
    ],
    requiredReps: 10,
    maxDurationSec: 90,
    approxDurationMin: 3,
    safety: [
      'Keep a wall, rail or sturdy chair within reach the whole time.',
      'Clear the space around you.',
      SKIP_IF_PAIN,
      STOP_IF_PAIN,
    ],
    liveCues: [...COMMON_CUES, 'knees_aligned', 'hips_level', 'trunk_steady', 'controlled_movement', 'switch_sides', 'good_rep', ...repCues(10), 'last_rep'],
    equipment: ['A wall, rail or sturdy chair to hold for balance', 'A phone or laptop camera'],
  },
  running: {
    type: 'running',
    version: PROTOCOL_VERSION,
    title: 'Treadmill running assessment',
    shortTitle: 'Running',
    summary:
      '30 to 45 seconds of running on a treadmill at a comfortable pace, recorded from the side. It looks at cadence, where your feet land and how much you bounce.',
    measures: [
      'Cadence (steps per minute)',
      'Where each foot lands relative to your hips (overstride)',
      'How much your body moves up and down with each step',
      'Knee bend at foot strike, trunk lean and left-right step timing',
    ],
    cameraSetup: {
      view: 'sagittal',
      distanceMeters: [2.5, 3.5],
      heightLabel: 'About hip height',
      instructions: [
        'Place the camera to the side of the treadmill, 2.5 to 3.5 metres away, at about hip height.',
        'Rest the camera on a stable surface away from the treadmill, so its vibration does not shake the picture.',
        WHOLE_BODY,
        'Turn side-on to the camera.',
      ],
      secondViewNote:
        'Pelvic drop and knee alignment need a view from in front or behind. This version records running from the side only, so they are not measured.',
    },
    movementInstructions: [
      'Warm up first, then run at a comfortable, steady pace.',
      'Keep running for 30 to 45 seconds while the camera records.',
      'Running in place is less representative than treadmill running, so use a treadmill if you can.',
    ],
    requiredReps: 16,
    maxDurationSec: 60,
    approxDurationMin: 2,
    safety: [
      'Use the treadmill safety clip and know where the stop button is.',
      'Start slowly and only run at a pace that feels comfortable.',
      SKIP_IF_PAIN,
      'Stop straight away if you feel pain, dizziness or unusual breathlessness.',
    ],
    liveCues: [...COMMON_CUES, 'turn_side_on', 'quicker_steps', 'trunk_steady'],
    equipment: ['A treadmill', 'A phone or laptop camera'],
  },
};

function cloneProtocol(p: AssessmentProtocol): AssessmentProtocol {
  return {
    ...p,
    measures: [...p.measures],
    cameraSetup: { ...p.cameraSetup, distanceMeters: [...p.cameraSetup.distanceMeters], instructions: [...p.cameraSetup.instructions] },
    movementInstructions: [...p.movementInstructions],
    safety: [...p.safety],
    liveCues: [...p.liveCues],
    equipment: [...p.equipment],
  };
}

/** Protocol for an assessment type (a copy; safe to mutate). Throws for unknown types. */
export function getProtocol(type: AssessmentType): AssessmentProtocol {
  const p = PROTOCOLS[type];
  if (!p) throw new Error(`Unknown assessment type: ${String(type)}`);
  return cloneProtocol(p);
}

export function listProtocols(): AssessmentProtocol[] {
  return ASSESSMENT_TYPES.map((t) => cloneProtocol(PROTOCOLS[t]));
}
