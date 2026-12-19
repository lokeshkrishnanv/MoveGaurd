/**
 * FAQ answers, grounded in the implementation (docs/ANALYSIS_SPEC.md, docs/API.md, apps/app settings, and the AI coach
 * summary in apps/app/src/services/ai/coach-input.ts) and in the hosted app's device-only mode. Deep links: #faq-<slug>.
 */
export interface FaqItem {
  slug: string;
  question: string;
  answer: readonly string[];
  /** Optional follow-up link rendered under the answer */
  link?: { label: string; href: string };
}

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    slug: 'what-is-moveguard',
    question: 'What is MoveGuard?',
    answer: [
      'MoveGuard is a movement-screening web app. It uses your device camera to track 33 body landmarks while you land from a jump, squat or run, measures patterns such as knee alignment, how softly you land and differences between your left and right sides, explains them in plain language and suggests corrective exercises.',
      'This hosted version needs no account: your profile, assessments and routines are saved only in your browser on this device. Nothing about your movement leaves the device unless you use the optional AI coach on a results page, which sends a summary of that result and any question you type, never video or keypoints.',
    ],
  },
  {
    slug: 'how-tracking-works',
    question: 'How does movement tracking work?',
    answer: [
      'MoveGuard uses MediaPipe pose tracking, which runs inside your browser and finds 33 landmarks, such as hips, knees and ankles, in each camera frame.',
      'Before recording, a setup check confirms that your whole body is visible, well lit, framed and steady. The recorded keypoints are then analysed: repetitions are segmented, and angles, timings and left/right differences are measured for each side.',
    ],
  },
  {
    slug: 'which-movements',
    question: 'Which movements can be assessed?',
    answer: [
      'Four assessments are available: jump landing, squat and single-leg squat, which are filmed from the front, and running, which is filmed from the side (for example on a treadmill). Each one comes with short on-screen and spoken instructions.',
    ],
  },
  {
    slug: 'camera',
    question: 'Does the application need a camera?',
    answer: [
      'Yes, assessments need a phone, tablet or computer camera and a browser that allows camera access. The camera is used only while an assessment is running, and you can stop it at any time.',
      'Your saved results, routines and the exercise library stay available without a camera.',
    ],
  },
  {
    slug: 'video',
    question: 'Does video leave the device?',
    answer: [
      'No. Camera frames are processed in memory by your browser and are never recorded or uploaded. Keypoints, measurements and results are saved only in your browser’s storage on this device, and MoveGuard has no account or server copy of them.',
      'The AI coach is optional and runs only when you press Explain, Ask or Listen on a results page. Explain and Ask send an anonymous summary of that one assessment to MoveGuard’s server function, which forwards it to Google Gemini: the assessment type and camera view, the score, category and confidence, the movement findings and measured values, whether you reported pain, and the IDs of your routine exercises. Ask also sends your question and the recent conversation. Listen sends the coach’s answer text to ElevenLabs to turn it into speech.',
      'Video, keypoints, the movement replay, your name and profile, dates and record IDs are never sent. MoveGuard’s server functions do not store these requests; Google and ElevenLabs process them under their own terms.',
    ],
    link: { label: 'Read the privacy policy', href: '/privacy' },
  },
  {
    slug: 'risk-score',
    question: 'What does the risk score mean?',
    answer: [
      'The score, from 0 to 100, summarises how far the measured movement patterns fall outside development thresholds, and is grouped as Low, Moderate or Elevated with a shape and a word, never colour alone.',
      'It currently comes from a development heuristic that has not been clinically validated, and it is labelled that way wherever it appears. It is a screening indicator, not a diagnosis and not a probability of injury.',
    ],
  },
  {
    slug: 'low-confidence',
    question: 'What happens when tracking confidence is low?',
    answer: [
      'Every analysis estimates how reliable the tracking was, based on how much of your body stayed visible, how steady the landmarks were, whether the camera view matched the assessment and how many repetitions were captured.',
      'When confidence is low, MoveGuard does not show a score. It asks you to retake the assessment and explains what to change, such as lighting, distance or framing.',
    ],
  },
  {
    slug: 'physiotherapists',
    question: 'Can physiotherapists review results?',
    answer: [
      'Not in the hosted version yet. Sharing results with a physiotherapist needs a cloud account, which this version does not offer.',
      'It is designed so that you choose which results to share with a manually verified physiotherapist, through a time-limited link that you can revoke at any time. They could add notes and record their own review without changing your original result.',
    ],
  },
  {
    slug: 'diagnosis',
    question: 'Is MoveGuard a medical diagnosis tool?',
    answer: [
      'No. MoveGuard is a movement-screening tool. It describes movement patterns and suggests general exercises, but it does not diagnose injuries or medical conditions.',
      'If you feel pain, stop and talk to a qualified healthcare professional.',
    ],
  },
  {
    slug: 'delete-data',
    question: 'How can I delete my data?',
    answer: [
      'In the app, open Settings and choose “Delete all my data”. This removes your profile, assessments, routines, routine logs and saved sessions from this browser. Choose “Download my data” first if you want a copy.',
      'Clearing your browser’s site data for MoveGuard also removes everything. On this website, you can change your cookie preferences at any time from the footer.',
    ],
  },
];

export function faqAnchor(slug: string): string {
  return `faq-${slug}`;
}
