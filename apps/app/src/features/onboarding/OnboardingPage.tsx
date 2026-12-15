import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { listProtocols } from '@moveguard/core';
import { Banner, Button, CameraIcon, LockIcon, MicIcon, Steps, TextField, type StepItem } from '@moveguard/ui';
import { PRIVACY_URL, TERMS_URL } from '../../config';
import { safeReturnPath, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { clearAttribution, readAttribution } from '../../services/data/attribution';
import { DISPLAY_NAME_MAX } from '../../services/data/profile';
import { userMessage } from '../../services/data/userMessage';
import { buildOnboardingProfile, clearDraft, optionalNameError, readDraft, writeDraft } from './onboardingProfile';

const STEPS: StepItem[] = [
  { id: 'about', label: 'About MoveGuard' },
  { id: 'privacy', label: 'Camera and privacy' },
];

function ConsentNote({ withScreening = false }: { withScreening?: boolean }) {
  return (
    <p className="mg-body-s mg-muted app-onboarding__consent">
      By continuing you accept the{' '}
      <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">
        Terms
      </a>{' '}
      and the{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
        Privacy Policy
      </a>
      .{withScreening && ' MoveGuard is a movement screening tool, not a medical diagnosis.'}
    </p>
  );
}

/** Short, skippable introduction (two screens). Both "Skip" and "Start" save a minimal profile and open the dashboard. */
export default function OnboardingPage() {
  const auth = useAuth();
  const repo = useRepository();
  const navigate = useNavigate();
  const location = useLocation();
  const initial = useMemo(readDraft, []);
  const [step, setStep] = useState(initial.step);
  const [name, setName] = useState(initial.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'skip' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const isLocal = auth.mode === 'local';
  const assessments = useMemo(() => listProtocols().map((p) => p.shortTitle), []);

  useEffect(() => writeDraft({ step, name }), [step, name]);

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
    if (issue) setStep(0);
    return !issue;
  };

  async function finish(kind: 'skip' | 'start') {
    if (saving || !validName()) return;
    setSaving(kind);
    setError(null);
    try {
      const profile = buildOnboardingProfile({
        existing: auth.me?.profile ?? null,
        name,
        attribution: readAttribution(),
        now: new Date(),
      });
      const saved = await repo.saveProfile(profile);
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

  const next = () => {
    if (validName()) setStep(1);
  };

  return (
    <div className="app-onboarding">
      <Steps steps={STEPS} current={step} label="Introduction progress" className="app-onboarding__steps" />

      {error && (
        <Banner tone="attention" title="Not saved" live>
          {error}
        </Banner>
      )}

      {step === 0 ? (
        <section className="app-onboarding__screen" aria-labelledby="onboarding-title">
          <p className="mg-eyebrow app-onboarding__eyebrow">Welcome to MoveGuard</p>
          <h1 id="onboarding-title" ref={headingRef} tabIndex={-1} className="mg-display-m">
            Check how you move, with the camera you already have.
          </h1>
          <p className="mg-body-l">
            MoveGuard guides you through short movement assessments, measures your movement from the camera and explains
            what it found in plain language. It then suggests a short routine and tracks your progress over time.
          </p>
          <div className="app-onboarding__assessments">
            <h2 className="mg-label">The assessments</h2>
            <ul className="app-chiplist">
              {assessments.map((title) => (
                <li key={title}>{title}</li>
              ))}
            </ul>
          </div>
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
            <Button onClick={next} disabled={saving !== null}>
              Next
            </Button>
          </div>
        </section>
      ) : (
        <section className="app-onboarding__screen" aria-labelledby="onboarding-title">
          <p className="mg-eyebrow app-onboarding__eyebrow">Before you start</p>
          <h1 id="onboarding-title" ref={headingRef} tabIndex={-1} className="mg-display-m">
            Your camera, your data.
          </h1>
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
                  Only needed if you turn on voice commands. It listens while you hold the talk button, never continuously.
                </p>
              </div>
            </li>
            <li>
              <LockIcon size={22} />
              <div>
                <h2 className="mg-title">Your data</h2>
                <p>
                  {isLocal
                    ? 'Everything stays in this browser on this device: your profile, measurements and routines. Nothing is sent to a server.'
                    : 'Measurements and body keypoints, never video, are sent to the MoveGuard server so your history stays with your account.'}{' '}
                  You can download or delete all of it at any time in Settings.
                </p>
              </div>
            </li>
          </ul>
          <ConsentNote withScreening />
          <div className="app-onboarding__actions">
            <Button variant="ghost" onClick={() => setStep(0)} disabled={saving !== null}>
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
