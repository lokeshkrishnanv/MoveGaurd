/**
 * Privacy policy and terms of service, written to match the implementation (docs/ARCHITECTURE.md, docs/API.md,
 * docs/ANALYSIS_SPEC.md, apps/app storage). Shared with the site search index.
 * The operating entity's legal name and contact details are deliberately not invented: the pages show an
 * editor's note until they are completed and reviewed by counsel.
 */
export type LegalBlock = { kind: 'p'; text: string } | { kind: 'ul'; items: readonly string[] };

export interface LegalSection {
  id: string;
  title: string;
  blocks: readonly LegalBlock[];
}

const p = (text: string): LegalBlock => ({ kind: 'p', text });
const ul = (...items: string[]): LegalBlock => ({ kind: 'ul', items });

export const PRIVACY_SECTIONS: readonly LegalSection[] = [
  {
    id: 'summary',
    title: 'Summary',
    blocks: [
      p('MoveGuard analyses your movement from body keypoints that are computed on your own device. Camera video is never recorded or uploaded.'),
      p('The hosted version of MoveGuard runs in device-only mode: there is no account or sign-in, and your profile, assessments, results and routines are stored only in your browser on the device you use.'),
      p('MoveGuard does not use advertising or analytics cookies and does not sell personal data.'),
    ],
  },
  {
    id: 'modes',
    title: 'How MoveGuard can run',
    blocks: [
      p('MoveGuard has two modes. Which one you use determines where your data is stored.'),
      ul(
        'Device-only mode (the hosted version): no account, no server. All data stays in your browser’s storage on this device and is labelled “On this device only” in the app.',
        'Cloud account mode (not enabled in the hosted version): you sign in with an email address and password, and your data is stored by the MoveGuard server so that it is available on several devices and can be shared with a physiotherapist.',
      ),
      p('The sections on cloud accounts, optional services and sharing describe how those features work when they are enabled. None of them is active in device-only mode.'),
    ],
  },
  {
    id: 'camera',
    title: 'Camera and video',
    blocks: [
      p('The camera is used only while you run an assessment, after your browser asks for permission. MediaPipe pose tracking runs inside your browser and converts each camera frame into 33 body keypoints (position and visibility). The frames themselves are processed in memory and discarded.'),
      p('MoveGuard never records, stores or uploads camera video or images. The skeleton replay you see in your results is drawn from keypoints, not from video.'),
      p('The pose-tracking model files are downloaded from the MoveGuard website when you first start an assessment. Your camera frames are not sent anywhere to do this.'),
    ],
  },
  {
    id: 'on-device',
    title: 'Data stored on your device',
    blocks: [
      p('In device-only mode, MoveGuard stores the following in your browser. It never leaves the device unless you download it yourself.'),
      ul(
        'Device profile: the name and preferences you enter (activity, experience level, units, reassessment interval).',
        'Assessments: recorded keypoints with timings, the measurements computed from them, results, explanations and baselines.',
        'Routines and routine logs: the exercises planned for you and the sessions you complete.',
        'Interrupted sessions: a recording in progress is checkpointed so it can be recovered after an interruption.',
        'Audio preferences and, where used, cached spoken cues.',
      ),
      p('Technical storage used: the IndexedDB databases “moveguard-local”, “moveguard-sessions” and “moveguard-audio”, and keys starting with “mg-” in local and session storage, for example “mg-theme” (light or dark theme), “mg-consent” (your cookie preferences on this website) and “mg-attribution” (campaign parameters, only with your consent).'),
    ],
  },
  {
    id: 'cloud',
    title: 'Data processed with a cloud account',
    blocks: [
      p('When cloud accounts are enabled and you create one, the following is processed by the MoveGuard server, which runs on Google Cloud, with data stored in Google Cloud Firestore and sign-in handled by Firebase Authentication:'),
      ul(
        'Account: your email address and a password managed by Firebase Authentication (MoveGuard never sees your password).',
        'Profile: display name, activity contexts, experience level, units, reassessment interval, the versions of the terms and privacy policy you accepted and, only with your consent, campaign parameters from your first visit.',
        'Assessments: body keypoints with timings and the video frame size, never video. The server recomputes the measurements, the score and the explanation from these keypoints.',
        'Results, baselines, routines, routine logs and, if you share results, physiotherapist notes and reviews.',
      ),
      p('Only you can read your data. Every request is authenticated, and browsers can never write to the database directly: all writes go through the server after authorisation checks.'),
    ],
  },
  {
    id: 'optional-services',
    title: 'Optional services',
    blocks: [
      p('Two optional services can be enabled by the operator of a cloud deployment. They are not used in device-only mode.'),
      ul(
        'Written explanations (Google Gemini): the server sends the assessment type, the movement findings with their sides and the measured values. No video, audio, keypoints, name or email address is sent. If the generated text does not match the measurements, it is discarded and a template explanation is used instead.',
        'Cloud voices (ElevenLabs): the server sends the identifier of a catalogued coaching cue and a voice identifier to generate speech. No recordings of you are sent.',
      ),
    ],
  },
  {
    id: 'microphone',
    title: 'Microphone and voice commands',
    blocks: [
      p('Where the app offers voice commands, they are optional and push-to-talk: the microphone listens only after you press the button, for a short moment. MoveGuard does not record or store audio.'),
      p('Voice commands use your browser’s speech recognition. Some browsers process speech on the device; others, such as Google Chrome, send the audio to the browser vendor’s speech service to transcribe it. The app tells you which applies before you turn voice commands on.'),
    ],
  },
  {
    id: 'cookies',
    title: 'Cookies, local storage and attribution',
    blocks: [
      p('This website and the app do not set advertising or analytics cookies and do not load third-party trackers. To count visits, they use Vercel Web Analytics from our hosting provider, which works without cookies and records anonymous page views (the page visited, the referring website, and country, browser and device type); identifiers and campaign parameters are removed from page addresses before they are sent. They store a small number of essential preferences in your browser, such as the theme and your cookie choice.'),
      p('If you allow “attribution” in the cookie preferences, campaign parameters in the address you arrived from (utm_source, utm_medium, utm_campaign, utm_term and utm_content) are kept in session storage for this visit and passed to the app when you open it. With a cloud account they are saved once in your profile. Without your consent they are ignored, and withdrawing consent deletes them from this browser.'),
      p('You can change your choice at any time with “Cookie preferences” in the footer.'),
    ],
  },
  {
    id: 'sharing',
    title: 'Sharing with physiotherapists',
    blocks: [
      p('Sharing is available only with a cloud account, and only when you choose it. You select which results to share, which profile details to include and how long the link stays valid (1 to 90 days).'),
      ul(
        'The share link contains a random token. The server stores only a fingerprint (hash) of it, and the token sits in the part of the address that browsers do not send to servers.',
        'Only a physiotherapist whose credentials have been verified manually can open a shared report, and the first verified physiotherapist to claim a link is the only one who can use it.',
        'Physiotherapists can add notes, suggest exercises and record a review. Your original results are never changed.',
        'You can revoke a link at any time; access ends immediately.',
      ),
    ],
  },
  {
    id: 'retention',
    title: 'How long data is kept',
    blocks: [
      ul(
        'Device-only mode: until you delete it in Settings or clear this site’s data in your browser.',
        'Cloud accounts: until you delete an assessment or your account. Deleting your account removes your stored data, revokes your share links and deletes your sign-in account.',
        'Campaign parameters: for the current browser session only, unless saved to a cloud profile as described above.',
      ),
    ],
  },
  {
    id: 'your-rights',
    title: 'Your choices and rights',
    blocks: [
      ul(
        'Access and export: “Download my data” in Settings saves all of your MoveGuard data as a file.',
        'Deletion: “Delete all my data” in Settings removes everything (on this device, or from your cloud account).',
        'Correction: you can edit your profile in Settings at any time.',
        'Consent: you can change cookie preferences in the footer, and you can revoke share links whenever you like.',
      ),
      p('Depending on where you live, you may have further rights under data-protection law, such as the right to object to processing or to complain to a supervisory authority.'),
    ],
  },
  {
    id: 'security',
    title: 'Security',
    blocks: [
      p('Connections are encrypted (HTTPS). In cloud mode, every request is verified with a sign-in token, input is validated with strict limits, requests are rate limited and errors never include personal data. Keys for optional services are kept on the server and never sent to browsers.'),
      p('No system is perfectly secure. If you believe your data has been exposed, contact us using the details below.'),
    ],
  },
  {
    id: 'children',
    title: 'Children',
    blocks: [
      p('MoveGuard is not intended for children under 16 unless a parent or guardian sets it up and supervises its use. We do not knowingly collect cloud account data from children under 16 without that involvement.'),
    ],
  },
  {
    id: 'screening',
    title: 'Screening, not diagnosis',
    blocks: [
      p('MoveGuard describes movement patterns. It does not provide medical diagnosis, and its results are not health records. The current score comes from a development heuristic that has not been clinically validated.'),
    ],
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    blocks: [
      p('If this policy changes, the “Last updated” date at the top changes too. Material changes are announced in the app before they take effect, and cloud account holders are asked to accept the new version.'),
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    blocks: [
      p('The operating entity’s legal name, address and privacy contact will be published here before public launch.'),
    ],
  },
];

export const TERMS_SECTIONS: readonly LegalSection[] = [
  {
    id: 'agreement',
    title: 'Agreement',
    blocks: [
      p('These terms apply to the MoveGuard website and web application. By using MoveGuard you agree to them. If you do not agree, please do not use MoveGuard.'),
    ],
  },
  {
    id: 'service',
    title: 'What MoveGuard is',
    blocks: [
      p('MoveGuard is a camera-based movement-screening tool. It measures how you land, squat and run from body keypoints, explains the movement patterns it detects and suggests general exercises.'),
      p('MoveGuard does not provide medical diagnosis, treatment or advice, and it does not estimate the probability of an injury.'),
    ],
  },
  {
    id: 'health',
    title: 'Health and safety',
    blocks: [
      ul(
        'Exercise only within your own ability, in a safe space with a stable, non-slip floor and enough room around you.',
        'Stop immediately if you feel pain, dizziness or discomfort, and consult a qualified healthcare professional.',
        'Do not use MoveGuard instead of professional advice, and talk to a professional before starting exercise if you have an injury or a medical condition.',
        'You are responsible for deciding whether an assessment or exercise is suitable for you.',
      ),
    ],
  },
  {
    id: 'eligibility',
    title: 'Who can use MoveGuard',
    blocks: [
      p('You must be at least 16 years old, or use MoveGuard with the involvement and supervision of a parent or guardian.'),
    ],
  },
  {
    id: 'modes',
    title: 'Device-only mode and accounts',
    blocks: [
      p('The hosted version runs in device-only mode without an account. Your data is stored in your browser, so it is not backed up: clearing browser data or losing the device removes it. Use “Download my data” to keep a copy.'),
      p('Where cloud accounts are offered, you are responsible for keeping your sign-in details secure and for activity under your account.'),
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable use',
    blocks: [
      p('You agree not to:'),
      ul(
        'record or assess another person without their permission, or upload anyone else’s data;',
        'use MoveGuard to make medical, employment, insurance or similar decisions about anyone;',
        'interfere with, overload or probe the security of the service, or bypass its limits;',
        'scrape the service, or use it to build a competing data set;',
        'misuse share links, or try to access data that has not been shared with you;',
        'use MoveGuard in breach of any law.',
      ),
    ],
  },
  {
    id: 'your-data',
    title: 'Your data',
    blocks: [
      p('Your data remains yours. You allow MoveGuard to process it only as needed to provide the service, as described in the privacy policy. You can export or delete it at any time from Settings.'),
    ],
  },
  {
    id: 'physiotherapists',
    title: 'Physiotherapists',
    blocks: [
      p('Where sharing is available, physiotherapists must have their credentials verified before they can open shared reports. They remain solely responsible for their professional judgement and must use shared data only to support the person who shared it, in line with their professional obligations.'),
    ],
  },
  {
    id: 'accuracy',
    title: 'Development status and accuracy',
    blocks: [
      p('MoveGuard is under active development. The current score comes from a development heuristic with engineering-default thresholds that have not been clinically validated, and it is labelled as such. No accuracy is claimed for any model until person-level evaluation and calibration are complete.'),
      p('Pose tracking can be affected by lighting, clothing, camera position and the environment. The exercise library is pending clinical review.'),
    ],
  },
  {
    id: 'availability',
    title: 'Availability and changes to the service',
    blocks: [
      p('We may change, suspend or discontinue features at any time, and we do not guarantee that MoveGuard will be available without interruption or errors.'),
    ],
  },
  {
    id: 'third-parties',
    title: 'Third-party components',
    blocks: [
      p('MoveGuard uses third-party software and services, including MediaPipe for pose tracking in your browser and, where enabled, Google Cloud, Firebase, Google Gemini and ElevenLabs. Their own terms may apply to your use of features that rely on them.'),
    ],
  },
  {
    id: 'ip',
    title: 'Intellectual property',
    blocks: [
      p('The MoveGuard software, design, text and illustrations are protected by intellectual property laws. You may use them only to use the service as intended.'),
    ],
  },
  {
    id: 'disclaimer',
    title: 'Disclaimer',
    blocks: [
      p('MoveGuard is provided “as is” and “as available”. To the extent permitted by law, we make no warranties about its accuracy, reliability or fitness for a particular purpose.'),
    ],
  },
  {
    id: 'liability',
    title: 'Limitation of liability',
    blocks: [
      p('To the extent permitted by law, we are not liable for any injury, loss or damage arising from your use of MoveGuard, including from exercises you choose to perform or decisions you make based on its results. Nothing in these terms limits liability that cannot be limited by law.'),
    ],
  },
  {
    id: 'termination',
    title: 'Ending your use',
    blocks: [
      p('You can stop using MoveGuard at any time and delete your data from Settings. We may suspend access to cloud features if these terms are breached.'),
    ],
  },
  {
    id: 'changes',
    title: 'Changes to these terms',
    blocks: [
      p('If these terms change, the “Last updated” date at the top changes too. Continuing to use MoveGuard after a change means you accept the updated terms.'),
    ],
  },
  {
    id: 'law',
    title: 'Governing law',
    blocks: [
      p('The governing law and place of jurisdiction will be stated here once the operating entity has been confirmed.'),
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    blocks: [
      p('The operating entity’s legal name, address and contact details will be published here before public launch.'),
    ],
  },
];
