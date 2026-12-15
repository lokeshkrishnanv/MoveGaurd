/**
 * Landing-page copy shared by the sections and the site search index (single source of truth).
 * Calm, specific, no statistics, no claims beyond what the implementation does (docs/DESIGN_SYSTEM.md §8).
 */

export interface SectionHeading {
  id: string;
  eyebrow: string;
  title: string;
  /** Short summary used by site search */
  summary: string;
}

export const SECTIONS = {
  why: {
    id: 'why',
    eyebrow: 'Why MoveGuard',
    title: 'Small movement habits add up, and they are hard to see for yourself.',
    summary: 'Movement habits accumulate, people often train without objective feedback, and one-off assessments are hard to scale.',
  },
  features: {
    id: 'features',
    eyebrow: 'Core capabilities',
    title: 'Measured from 33 points on your body',
    summary: 'Full-body tracking, jump-landing, squat and running assessments, knee alignment, asymmetry, landing mechanics, fatigue drift, exercises, audio coaching and progress.',
  },
  demo: {
    id: 'demo',
    eyebrow: 'Product demonstration',
    title: 'Explore a simulated assessment',
    summary: 'An interactive skeleton replay with knee alignment, landing analysis, a movement timeline, a risk indicator and tracking confidence, computed on simulated movement.',
  },
  how: {
    id: 'how-it-works',
    eyebrow: 'How it works',
    title: 'From camera to corrective routine in six steps',
    summary: 'Set up the camera, perform a guided movement, let the system track your body, review the analysis, follow corrective exercises, re-test.',
  },
  privacy: {
    id: 'privacy',
    eyebrow: 'Privacy and responsible AI',
    title: 'Your camera video stays on your device.',
    summary: 'On-device video processing, keypoint-based analysis, no video uploads, transparent confidence, user control and physiotherapist involvement.',
  },
  about: {
    id: 'about',
    eyebrow: 'About',
    title: 'A movement-screening tool for people who train',
    summary: 'What MoveGuard is, who it is for, the improvement cycle, screening rather than diagnosis, and its current development status.',
  },
  faq: {
    id: 'faq',
    eyebrow: 'FAQ',
    title: 'Frequently asked questions',
    summary: 'Answers about tracking, cameras, video, the risk score, confidence, physiotherapists, diagnosis and deleting data.',
  },
} as const satisfies Record<string, SectionHeading>;

export interface WhyPoint {
  title: string;
  text: string;
}

export const WHY_STATEMENT =
  'The way you land, squat and run repeats every time you train. Small habits in those movements are easy to miss while you are busy moving.';

export const WHY_POINTS: readonly WhyPoint[] = [
  {
    title: 'Movement habits accumulate',
    text: 'A knee that drifts inward on one landing is easy to ignore. Repeated session after session, it becomes part of how you move.',
  },
  {
    title: 'Training often happens without feedback',
    text: 'Many people train alone, with no objective view of their form. A mirror shows one angle, and only while you are watching it.',
  },
  {
    title: 'Traditional assessments are hard to scale',
    text: 'A movement assessment with a physiotherapist or coach is valuable, but it needs their time, a suitable space and an appointment.',
  },
  {
    title: 'One-off assessments are snapshots',
    text: 'A single assessment rarely tells you whether a change has stuck. Continuous feedback needs a way to re-test on your own schedule.',
  },
  {
    title: 'Understanding comes before improvement',
    text: 'People need a simple way to see their movement patterns, understand them in plain language and check whether they improve.',
  },
];

export interface Capability {
  id: string;
  title: string;
  text: string;
}

/** The eleven capabilities from the product brief, in presentation order. */
export const CAPABILITIES: readonly Capability[] = [
  {
    id: 'tracking',
    title: 'Full-body movement tracking',
    text: 'Pose tracking finds 33 body landmarks in every camera frame, from shoulders to toes. Before anything is recorded, a setup check confirms that your whole body is visible, well lit, framed and steady.',
  },
  {
    id: 'jump',
    title: 'Jump-landing assessment',
    text: 'Three landings from a low box, filmed from the front, show how your knees line up and how softly you land.',
  },
  {
    id: 'squat',
    title: 'Squat assessment',
    text: 'A set of body-weight squats measures depth, knee alignment, trunk position and how consistent your repetitions are.',
  },
  {
    id: 'running',
    title: 'Running analysis',
    text: 'Filmed from the side, for example on a treadmill, running is measured for cadence, overstride, bounce and knee bend at foot strike.',
  },
  {
    id: 'knee',
    title: 'Knee alignment',
    text: 'The angle between thigh and shin, seen from the front, shows whether a knee moves inward of the hip–ankle line as you land or squat.',
  },
  {
    id: 'asymmetry',
    title: 'Left/right movement asymmetry',
    text: 'Measurements are taken per side and labelled L and R, so a difference between your left and right leg is visible rather than averaged away.',
  },
  {
    id: 'landing',
    title: 'Landing mechanics',
    text: 'Knee bend at touchdown, extra bend after it and the time it takes to settle describe how gradually a landing is absorbed.',
  },
  {
    id: 'fatigue',
    title: 'Fatigue-related movement changes',
    text: 'Comparing the first and last third of a set shows whether depth, knee alignment or trunk position change as you tire.',
  },
  {
    id: 'exercises',
    title: 'Personalised corrective exercises',
    text: 'Findings map to a short routine from the exercise library, with sets, repetitions, demonstrations and plain instructions. The library is pending clinical review.',
  },
  {
    id: 'coaching',
    title: 'Live audio coaching',
    text: 'Spoken cues guide your setup, count repetitions and remind you of form during assessments and routines, so you can keep your eyes off the screen.',
  },
  {
    id: 'progress',
    title: 'Reassessment and progress tracking',
    text: 'Re-test after a few weeks, choose a baseline and see measured changes against your own earlier results, never against a population norm.',
  },
];

export interface HowStep {
  title: string;
  text: string;
}

export const HOW_STEPS: readonly HowStep[] = [
  {
    title: 'Set up the camera',
    text: 'Place your phone or laptop at about hip height, a few steps away, so your whole body fits in the frame. MoveGuard checks lighting, distance and framing and tells you what to adjust.',
  },
  {
    title: 'Perform a guided movement',
    text: 'Choose jump landing, squat, single-leg squat or running, then follow the short on-screen and spoken instructions for the set.',
  },
  {
    title: 'Let the system track your body',
    text: 'Pose tracking runs in your browser and records 33 keypoints per frame. If tracking drops out, MoveGuard pauses and tells you why.',
  },
  {
    title: 'Review the analysis',
    text: 'See measurements for each side, findings in plain language, a skeleton replay of your movement and how confident the tracking was.',
  },
  {
    title: 'Follow corrective exercises',
    text: 'Work through a short routine matched to your findings, with demonstrations, timers and optional spoken cues.',
  },
  {
    title: 'Re-test and track progress',
    text: 'Repeat the assessment later and compare it with your own baseline to see what changed and what stayed the same.',
  },
];

export interface PrivacyPoint {
  title: string;
  text: string;
}

export const PRIVACY_POINTS: readonly PrivacyPoint[] = [
  {
    title: 'On-device video processing',
    text: 'MediaPipe pose tracking runs inside your browser. Camera frames are analysed in memory and are never recorded.',
  },
  {
    title: 'Keypoint-based analysis',
    text: 'The analysis works with 33 body keypoints per frame (position and visibility), not with images of you.',
  },
  {
    title: 'No video uploads',
    text: 'In this device-only version, everything stays in your browser. With a cloud account, only keypoints and measurements are sent to the MoveGuard server, never video.',
  },
  {
    title: 'Transparent confidence',
    text: 'Every result shows how reliable the tracking was. When confidence is low, MoveGuard asks for a retake instead of guessing.',
  },
  {
    title: 'You stay in control',
    text: 'Download or delete your data from Settings at any time. Sharing is always opt-in and can be revoked.',
  },
  {
    title: 'Physiotherapist involvement',
    text: 'With a cloud account, results can be shared with manually verified physiotherapists, who can add notes and a review without altering the original result.',
  },
];

export const AUDIENCES: readonly { title: string; text: string }[] = [
  { title: 'Students', text: 'who play sport at school or university and want feedback without special equipment.' },
  { title: 'Athletes', text: 'who want to keep an eye on landing and running mechanics between coaching sessions.' },
  { title: 'Gym-goers', text: 'who train on their own and want an objective look at their squat.' },
  { title: 'Physiotherapists', text: 'who want measured movement data that their clients can collect at home.' },
];

export const CYCLE: readonly string[] = ['Scan', 'Analyse', 'Understand', 'Correct', 'Coach', 'Re-test', 'Track'];

export const CTA = {
  title: 'Your movement deserves attention.',
  text: 'Start understanding how you move and take a more informed approach to movement improvement.',
  action: 'Start with MoveGuard',
} as const;

export const SCREENING_STATEMENT = 'MoveGuard is a movement-screening tool. It does not provide medical diagnosis.';
