import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { listProtocols, type ActivityContext, type ExperienceLevel } from '@moveguard/core';
import { Banner, Button, CameraIcon, Checkbox, InfoIcon, LockIcon, MicIcon, RadioGroup, Steps, TextField, type StepItem } from '@moveguard/ui';
import { LandingLink } from '../../components/LandingLink';
import { safeReturnPath, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { clearAttribution, readAttribution } from '../../services/data/attribution';
import { ACTIVITY_CONTEXTS, DISPLAY_NAME_MAX, MAX_ACTIVITY_CONTEXTS } from '../../services/data/profile';
import { requestPersistentStorage } from '../../services/data/storagePersistence';
import { userMessage } from '../../services/data/userMessage';
import { durationLine, viewLabel } from '../assessment/select/selectModel';
import { ACTIVITY_LABELS, EXPERIENCE_OPTIONS } from '../settings/profileOptions';
import { DEFAULT_EXPERIENCE, buildOnboardingProfile, clearDraft, optionalNameError, readDraft, writeDraft } from './onboardingProfile';

const STEPS: StepItem[] = [
  { id: 'about', label: 'About MoveGuard' },
  { id: 'activity', label: 'Your activity' },
  { id: 'privacy', label: 'Camera and privacy' },
];

const ABOUT = 0;
const ACTIVITY = 1;
const PRIVACY = 2;

const CAMERA_PLACEMENT: Record<'frontal' | 'sagittal', string> = {
  frontal: 'camera in front of you',
  sagittal: 'camera to your side',
};

function ConsentNote({ withScreening = false }: { withScreening?: boolean }) {
  return (
    <p className="mg-body-s mg-muted app-onboarding__consent">
      By continuing you accept the{' '}
      <LandingLink path="/terms" newTab>
        Terms
      </LandingLink>{' '}
      and the{' '}
      <LandingLink path="/privacy" newTab>
        Privacy Policy
      </LandingLink>
      .{withScreening && ' MoveGuard is a movement screening tool, not a medical diagnosis.'}
    </p>
  );
}

/** What each assessment involves, how long it takes and which camera view it needs (from the protocol definitions). */
function AssessmentIntro() {
  const protocols = useMemo(listProtocols, []);
  return (
    <div className="app-onboarding__assessments">
      <h2 className="mg-label">The assessments</h2>
      <dl className="app-facts">
        {protocols.map((p) => (
          <div key={p.type}>
            <dt>{p.shortTitle}</dt>
            <dd>
              {p.summary}
              <span className="app-facts__more">
                {durationLine(p)} · {viewLabel(p.cameraSetup.view)}, {CAMERA_PLACEMENT[p.cameraSetup.view]}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Heading({ headingRef, children }: { headingRef: RefObject<HTMLHeadingElement | null>; children: string }) {
  return (
    <h1 id="onboarding-title" ref={headingRef} tabIndex={-1} className="mg-display-m">
      {children}
    </h1>
  );
}

/**
 * Short, skippable introduction in three screens: about MoveGuard, your activity (optional) and camera and privacy.
 * "Skip intro" and "Start" both save a minimal profile and open the dashboard (or the page the person was opening).
 */
export default function OnboardingPage() {
  const auth = useAuth();
  const repo = useRepository();
  const navigate = useNavigate();
  const location = useLocation();
  const initial = useMemo(readDraft, []);
  const [step, setStep] = useState(initial.step);
  const [name, setName] = useState(initial.name);
  const [activities, setActivities] = useState<ActivityContext[]>(initial.activities);
  const [experience, setExperience] = useState<ExperienceLevel>(initial.experience);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'skip' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const isLocal = auth.mode === 'local';
  const tooManyActivities = activities.length > MAX_ACTIVITY_CONTEXTS;

  useEffect(() => writeDraft({ step, name, activities, experience }), [step, name, activities, experience]);

  // Move focus to the new screen's heading when the step changes (not on first load).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const validName = (): boolean => {
    const issue = optionalNameError(name);
    setNameError(issue);
    if (issue) setStep(ABOUT);
    return !issue;
  };

  async function finish(kind: 'skip' | 'start') {
    if (saving || !validName()) return;
    if (tooManyActivities) {
      setStep(ACTIVITY);
      return;
    }
    setSaving(kind);
    setError(null);
    try {
      const profile = buildOnboardingProfile({
        existing: auth.me?.profile ?? null,
        name,
        activities,
        experience,
        // Consented campaign parameters (mg_attr=1) are saved once to a cloud profile; device profiles never keep them.
        attribution: isLocal ? null : readAttribution(),
        now: new Date(),
      });
      const saved = await repo.saveProfile(profile);
      // Device-only data lives in this browser: ask once that the browser keeps it (Safari clears unused site data).
      if (isLocal) void requestPersistentStorage();
      clearAttribution();
      clearDraft();
      if (auth.applyProfile) auth.applyProfile(saved);
      else await auth.refreshMe();
      // A deep link that was sent here first (e.g. /assess/squat) opens once the intro is done.
      navigate(safeReturnPath((location.state as { from?: unknown } | null)?.from) ?? '/dashboard', { replace: true });
    } catch (err) {
      setError(userMessage(err, 'We could not save your profile. Please try again.'));
      setSaving(null);
    }
  }

  const toggleActivity = (activity: ActivityContext, checked: boolean) =>
    setActivities((prev) => (checked ? [...prev.filter((a) => a !== activity), activity] : prev.filter((a) => a !== activity)));

  /** "Skip this step": the defaults (no activities, beginner level), which Settings can change later. */
  const skipActivity = () => {
    setActivities([]);
    setExperience(DEFAULT_EXPERIENCE);
    setStep(PRIVACY);
  };

  return (
    <div className="app-onboarding">
      <Steps steps={STEPS} current={step} label="Introduction progress" className="app-onboarding__steps" />

      {error && (
        <Banner tone="attention" title="Not saved" live>
          {error}
        </Banner>
      )}

      {step === ABOUT && (
        <section className="app-onboarding__screen" aria-labelledby="onboarding-title">
          <p className="mg-eyebrow app-onboarding__eyebrow">Welcome to MoveGuard</p>
          <Heading headingRef={headingRef}>Check how you move, with the camera you already have.</Heading>
          <p className="mg-body-l">
            MoveGuard guides you through short movement assessments, measures your movement from the camera and explains
            what it found in plain language. It then suggests a short routine and tracks your progress over time.
          </p>
          <AssessmentIntro />
          <p className="app-onboarding__note">
            MoveGuard is a screening tool. It can point out movement patterns worth working on, but it cannot diagnose an
            injury or tell you whether you will get hurt.
          </p>
          <TextField
            label="What should we call you?"
            hint="You can change it later in Settings."
            optional
            value={name}
            maxLength={DISPLAY_NAME_MAX + 20}
            autoComplete="nickname"
            error={nameError ?? undefined}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            widthChars={28}
          />
          <ConsentNote />
          <div className="app-onboarding__actions">
            <Button variant="ghost" onClick={() => void finish('skip')} loading={saving === 'skip'} loadingText="Saving" disabled={saving !== null}>
              Skip intro
            </Button>
            <Button onClick={() => validName() && setStep(ACTIVITY)} disabled={saving !== null}>
              Next
            </Button>
          </div>
        </section>
      )}

      {step === ACTIVITY && (
        <section className="app-onboarding__screen" aria-labelledby="onboarding-title">
          <p className="mg-eyebrow app-onboarding__eyebrow">Optional</p>
          <Heading headingRef={headingRef}>Your activity.</Heading>
          <p className="mg-body-l">
            Your experience level decides how hard the exercises in your routine are. You can skip this and change it later in
            Settings.
          </p>
          <RadioGroup<ExperienceLevel>
            label="Experience level"
            options={EXPERIENCE_OPTIONS}
            value={experience}
            onChange={setExperience}
          />
          <fieldset className="app-fieldset">
            <legend className="mg-label">Activities you do</legend>
            <p className="mg-body-s mg-muted app-fieldset__hint">
              Optional. Choose up to {MAX_ACTIVITY_CONTEXTS}. You can include them in your Risk Passport report for context.
            </p>
            <div className="app-checkgrid">
              {ACTIVITY_CONTEXTS.map((activity) => (
                <Checkbox
                  key={activity}
                  label={ACTIVITY_LABELS[activity]}
                  checked={activities.includes(activity)}
                  onChange={(e) => toggleActivity(activity, e.target.checked)}
                />
              ))}
            </div>
            {tooManyActivities && (
              <p className="app-field-error" role="alert">
                Choose up to {MAX_ACTIVITY_CONTEXTS} activities.
              </p>
            )}
          </fieldset>
          <div className="app-onboarding__actions">
            <Button variant="ghost" onClick={() => setStep(ABOUT)} disabled={saving !== null}>
              Back
            </Button>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--mg-space-3)' }}>
              <Button variant="secondary" onClick={skipActivity} disabled={saving !== null}>
                Skip this step
              </Button>
              <Button onClick={() => !tooManyActivities && setStep(PRIVACY)} disabled={saving !== null}>
                Next
              </Button>
            </div>
          </div>
        </section>
      )}

      {step === PRIVACY && (
        <section className="app-onboarding__screen" aria-labelledby="onboarding-title">
          <p className="mg-eyebrow app-onboarding__eyebrow">Before you start</p>
          <Heading headingRef={headingRef}>Your camera, your data.</Heading>
          <ul className="app-onboarding__facts">
            <li>
              <CameraIcon size={22} />
              <div>
                <h2 className="mg-title">Camera</h2>
                <p>
                  MoveGuard asks for your camera only when you start an assessment. The video is analysed on this device and is
                  never recorded or uploaded. On a phone, use the rear camera, propped up so your whole body is in view.
                </p>
              </div>
            </li>
            <li>
              <MicIcon size={22} />
              <div>
                <h2 className="mg-title">Microphone</h2>
                <p>
                  Only used if you turn on voice commands. Each press of the microphone button listens for a few seconds (up to
                  about 6), never continuously, and your browser asks for access the first time. If your browser cannot
                  recognise speech on this device, it may send that short recording to its maker&apos;s online speech service;
                  MoveGuard asks before using one and never records or stores the audio.
                </p>
              </div>
            </li>
            <li>
              <LockIcon size={22} />
              <div>
                <h2 className="mg-title">Your data</h2>
                <p>
                  {isLocal
                    ? 'Your profile, assessments and routines are stored only in this browser on this device. MoveGuard has no account or server copy of them.'
                    : 'Measurements and body keypoints, never video, are sent to the MoveGuard server so your history stays with your account.'}{' '}
                  You can download or delete all of it at any time in Settings. Page visits are counted anonymously, without
                  cookies.
                </p>
              </div>
            </li>
            <li>
              <InfoIcon size={22} />
              <div>
                <h2 className="mg-title">AI coach (optional)</h2>
                <p>
                  Results pages offer an AI coach. Only when you press Explain or Ask, a summary of that assessment and your
                  question are sent through MoveGuard&apos;s server to Google Gemini; Listen sends the coach&apos;s text to
                  ElevenLabs. Your video, body landmarks and name are never sent. You will see this again before the first
                  request.
                </p>
              </div>
            </li>
          </ul>
          <ConsentNote withScreening />
          <div className="app-onboarding__actions">
            <Button variant="ghost" onClick={() => setStep(ACTIVITY)} disabled={saving !== null}>
              Back
            </Button>
            <Button onClick={() => void finish('start')} loading={saving === 'start'} loadingText="Saving" disabled={saving !== null}>
              Start
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
