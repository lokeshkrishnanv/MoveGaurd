import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ANALYSIS_VERSION, type ActivityContext, type Capabilities, type ExperienceLevel, type UserProfile } from '@moveguard/core';
import {
  Banner,
  Button,
  Checkbox,
  ConfirmDialog,
  DownloadIcon,
  ExternalIcon,
  RadioGroup,
  Select,
  TextField,
  ThemeToggle,
  TrashIcon,
  useToast,
} from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { APP_VERSION, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../../config';
import { useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { noteDeviceDataDeleted } from '../../services/data/deviceData';
import { downloadBlob, exportFileName } from '../../services/data/download';
import { ACTIVITY_CONTEXTS, MAX_ACTIVITY_CONTEXTS, displayNameError, normalizeDisplayName } from '../../services/data/profile';
import { userMessage } from '../../services/data/userMessage';
import AudioSettingsPanel from './AudioSettingsPanel';

const ACTIVITY_LABELS: Record<ActivityContext, string> = {
  running: 'Running',
  team_sport: 'Team sport',
  court_sport: 'Court sport',
  gym: 'Gym training',
  dance: 'Dance',
  general_fitness: 'General fitness',
  returning_to_activity: 'Returning to activity',
};

const EXPERIENCE_OPTIONS: { value: ExperienceLevel; label: string; description: string }[] = [
  { value: 'new', label: 'New to training', description: 'Your routine starts with the gentlest versions of each exercise.' },
  { value: 'regular', label: 'Train regularly', description: 'Routines can include harder versions of each exercise.' },
  { value: 'competitive', label: 'Competitive', description: 'You compete in a sport. Routines can include harder versions of each exercise.' },
];

const REASSESS_OPTIONS = [14, 21, 28, 42, 56].map((days) => ({ value: String(days), label: `Every ${days / 7} weeks` }));

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section className="app-settings__section" aria-labelledby={`${id}-title`}>
      <div className="app-settings__aside">
        <h2 id={`${id}-title`} className="mg-headline">
          {title}
        </h2>
        {intro && <p className="mg-body-s mg-muted">{intro}</p>}
      </div>
      <div className="app-settings__content">{children}</div>
    </section>
  );
}

// ───────────────────────────── Profile ─────────────────────────────

function ProfileForm({ profile }: { profile: UserProfile }) {
  const auth = useAuth();
  const repo = useRepository();
  const toast = useToast();
  const [name, setName] = useState(profile.displayName);
  const [activities, setActivities] = useState<ActivityContext[]>(profile.activityContexts);
  const [experience, setExperience] = useState<ExperienceLevel>(profile.experienceLevel);
  const [reassessDays, setReassessDays] = useState(String(profile.reassessmentIntervalDays));
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reassessOptions = REASSESS_OPTIONS.some((o) => o.value === reassessDays)
    ? REASSESS_OPTIONS
    : [...REASSESS_OPTIONS, { value: reassessDays, label: `Every ${reassessDays} days` }];
  const tooManyActivities = activities.length > MAX_ACTIVITY_CONTEXTS;

  const toggleActivity = (activity: ActivityContext, checked: boolean) =>
    setActivities((prev) => (checked ? [...prev.filter((a) => a !== activity), activity] : prev.filter((a) => a !== activity)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const issue = displayNameError(name);
    setNameError(issue);
    if (issue || tooManyActivities) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await repo.saveProfile({
        ...profile,
        displayName: normalizeDisplayName(name),
        activityContexts: ACTIVITY_CONTEXTS.filter((a) => activities.includes(a)),
        experienceLevel: experience,
        reassessmentIntervalDays: Number(reassessDays),
      });
      if (auth.applyProfile) auth.applyProfile(saved);
      else await auth.refreshMe();
      setName(saved.displayName);
      toast.show({ title: 'Profile saved', tone: 'success' });
    } catch (err) {
      setError(userMessage(err, 'We could not save your profile. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="app-settings__form" onSubmit={(e) => void submit(e)} noValidate>
      <TextField
        label="Display name"
        hint="Used to greet you in the app."
        value={name}
        autoComplete="nickname"
        required
        widthChars={28}
        error={nameError ?? undefined}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(null);
        }}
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
      <RadioGroup<ExperienceLevel>
        label="Experience level"
        hint="Used to choose how hard the exercises in your routine are."
        options={EXPERIENCE_OPTIONS}
        value={experience}
        onChange={setExperience}
      />
      <Select
        label="Reassessment reminder"
        hint="How often your dashboard suggests repeating an assessment."
        options={reassessOptions}
        value={reassessDays}
        onChange={(e) => setReassessDays(e.target.value)}
      />
      {error && (
        <Banner tone="attention" title="Not saved" live>
          {error}
        </Banner>
      )}
      <div>
        <Button type="submit" loading={saving} loadingText="Saving">
          Save profile
        </Button>
      </div>
    </form>
  );
}

// ───────────────────────────── Privacy and data ─────────────────────────────

function DataSection() {
  const auth = useAuth();
  const repo = useRepository();
  const toast = useToast();
  const isLocal = auth.mode === 'local';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');

  const download = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const blob = await repo.exportData();
      downloadBlob(blob, exportFileName());
      toast.show({ title: 'Your data was downloaded', body: 'Check your downloads folder for the JSON file.', tone: 'success' });
    } catch (err) {
      setExportError(userMessage(err, 'We could not prepare your data. Please try again.'));
    } finally {
      setExporting(false);
    }
  };

  const deleteEverything = async () => {
    try {
      if (!isLocal) {
        if (!password) throw new Error('Enter your password to confirm.');
        await auth.reauthenticate(password);
      }
      await repo.deleteAllData();
    } catch (err) {
      throw new Error(userMessage(err, 'We could not delete your data. Nothing was changed. Please try again.'));
    }
    // Real success only: the deletion call finished. The route guard then leaves this page.
    noteDeviceDataDeleted();
    setConfirming(false);
    await auth.signOut().catch(() => undefined);
  };

  return (
    <>
      <dl className="app-facts">
        <div>
          <dt>Video</dt>
          <dd>Analysed live on this device. Never recorded, stored or uploaded.</dd>
        </div>
        <div>
          <dt>Profile, measurements and routines</dt>
          <dd>
            {isLocal
              ? 'Stored only in this browser on this device. Nothing is sent to a server.'
              : 'Stored with your MoveGuard account on the MoveGuard server, together with body keypoints (not video).'}
          </dd>
        </div>
        <div>
          <dt>Unfinished sessions</dt>
          <dd>Kept in this browser so an interrupted assessment can be resumed.</dd>
        </div>
      </dl>

      <div className="app-settings__row">
        <div>
          <h3 className="mg-title">Download my data</h3>
          <p className="mg-body-s mg-muted">A JSON file with everything MoveGuard has stored for you.</p>
        </div>
        <Button variant="secondary" iconStart={<DownloadIcon size={18} />} onClick={() => void download()} loading={exporting} loadingText="Preparing">
          Download my data
        </Button>
      </div>
      {exportError && (
        <Banner tone="attention" title="Download failed" live>
          {exportError}
        </Banner>
      )}

      <div className="app-settings__row">
        <div>
          <h3 className="mg-title">Delete all my data</h3>
          <p className="mg-body-s mg-muted">
            {isLocal
              ? 'Permanently removes your profile, assessments, routines and saved sessions from this browser.'
              : 'Permanently deletes your MoveGuard account and everything stored with it.'}
          </p>
        </div>
        <Button variant="danger" iconStart={<TrashIcon size={18} />} onClick={() => setConfirming(true)}>
          Delete all my data
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Delete all your MoveGuard data?"
        description={
          isLocal
            ? 'This permanently deletes your profile, assessments, routines, routine logs and saved sessions from this browser. It cannot be undone. Download your data first if you want a copy.'
            : 'This permanently deletes your account, assessments, routines and shared passports. It cannot be undone. Download your data first if you want a copy.'
        }
        destructive
        confirmPhrase="DELETE"
        confirmLabel="Delete everything"
        busyLabel="Deleting"
        onConfirm={deleteEverything}
        onCancel={() => {
          setConfirming(false);
          setPassword('');
        }}
      >
        {!isLocal && (
          <TextField
            label="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </ConfirmDialog>
    </>
  );
}

// ───────────────────────────── Scoring transparency ─────────────────────────────

function ScoringSection() {
  const repo = useRepository();
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    repo.getCapabilities().then(
      (value) => active && setCaps(value),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [repo, attempt]);

  if (failed) {
    return (
      <Banner tone="caution" title="Could not load scoring details" action={<Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
        Check your connection and try again.
      </Banner>
    );
  }
  if (!caps) return <p className="mg-body-s mg-muted" role="status">Loading scoring details</p>;

  const model = caps.riskModel.available;
  return (
    <dl className="app-facts">
      <div>
        <dt>Movement score</dt>
        <dd>
          <strong>{model ? `Trained model, version ${caps.riskModel.version ?? 'unknown'}` : 'Development heuristic (not validated)'}</strong>
          <span className="app-facts__more">
            {model
              ? 'Scores come from a trained model. It screens movement patterns and does not diagnose injuries.'
              : 'Scores come from fixed rules applied to your measurements. They have not been validated against injury outcomes, so read the score as a guide to how you move, not a prediction of injury.'}
          </span>
        </dd>
      </div>
      <div>
        <dt>Explanations</dt>
        <dd>
          {caps.explanations.provider === 'gemini'
            ? 'Written by Google Gemini on the MoveGuard server from your measurements, checked before they are shown, with a fixed template as the fallback.'
            : 'Written from fixed templates using your measurements. No AI text generation is involved.'}
        </dd>
      </div>
      <div>
        <dt>Voice coaching</dt>
        <dd>{caps.tts.provider === 'elevenlabs' ? 'ElevenLabs voices through the MoveGuard server, or your device voice.' : "Your device's built-in voice."}</dd>
      </div>
      <div>
        <dt>Analysis version</dt>
        <dd>
          <code className="mg-data">{ANALYSIS_VERSION}</code>
        </dd>
      </div>
    </dl>
  );
}

// ───────────────────────────── Account (cloud only) ─────────────────────────────

function AccountSection() {
  const auth = useAuth();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const user = auth.user;

  const resend = async () => {
    if (!auth.sendVerificationEmail || sending) return;
    setSending(true);
    try {
      await auth.sendVerificationEmail();
      toast.show({ title: 'Verification email sent', body: 'Check your inbox for the link.', tone: 'success' });
    } catch (err) {
      toast.show({ title: 'Email not sent', body: userMessage(err), tone: 'attention' });
    } finally {
      setSending(false);
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await auth.signOut();
    } catch (err) {
      toast.show({ title: 'Could not sign out', body: userMessage(err), tone: 'attention' });
      setSigningOut(false);
    }
  };

  return (
    <>
      <dl className="app-facts">
        <div>
          <dt>Email</dt>
          <dd>{user?.email ?? 'Not available'}</dd>
        </div>
        <div>
          <dt>Email verification</dt>
          <dd>{user?.emailVerified ? 'Verified' : 'Not verified yet'}</dd>
        </div>
      </dl>
      <div className="app-settings__actions">
        {!user?.emailVerified && auth.sendVerificationEmail && (
          <Button variant="secondary" onClick={() => void resend()} loading={sending} loadingText="Sending">
            Resend verification email
          </Button>
        )}
        <ButtonLink to="/reset-password" variant="secondary">
          Change password
        </ButtonLink>
        <Button variant="ghost" onClick={() => void signOut()} loading={signingOut} loadingText="Signing out">
          Sign out
        </Button>
      </div>
    </>
  );
}

// ───────────────────────────── Page ─────────────────────────────

export default function SettingsPage() {
  const auth = useAuth();
  const isLocal = auth.mode === 'local';
  const profile = auth.me?.profile ?? null;

  return (
    <div className="app-page app-settings">
      <header className="app-page__header">
        <h1 className="mg-display-m">Settings</h1>
        <p className="mg-body-l mg-muted">
          {isLocal
            ? 'MoveGuard runs on this device only. Your settings and data stay in this browser.'
            : 'Manage your MoveGuard account, preferences and data.'}
        </p>
      </header>

      <Section id="profile" title="Profile" intro="Only what MoveGuard needs. No age, weight or medical history.">
        {profile ? (
          <ProfileForm key={profile.onboardingCompletedAt ?? 'profile'} profile={profile} />
        ) : (
          <div className="app-settings__empty">
            <p>Finish the short introduction to set up your profile.</p>
            <ButtonLink to="/onboarding" variant="secondary">
              Continue the introduction
            </ButtonLink>
          </div>
        )}
      </Section>

      <Section id="appearance" title="Appearance">
        <div className="app-settings__row">
          <div>
            <h3 className="mg-title">Dark theme</h3>
            <p className="mg-body-s mg-muted">Remembered on this device.</p>
          </div>
          <ThemeToggle />
        </div>
      </Section>

      <Section id="audio" title="Audio" intro="Spoken coaching during assessments and routines.">
        <AudioSettingsPanel />
      </Section>

      <Section id="data" title="Privacy and data" intro="What is stored where, and how to take it with you or remove it.">
        <DataSection />
      </Section>

      <Section id="scoring" title="How scoring works" intro="What produces your scores and explanations in this version.">
        <ScoringSection />
      </Section>

      {!isLocal && (
        <Section id="account" title="Account">
          <AccountSection />
        </Section>
      )}

      <Section id="about" title="About">
        <dl className="app-facts">
          <div>
            <dt>Mode</dt>
            <dd>{isLocal ? 'On this device only. No account, no server.' : 'MoveGuard account'}</dd>
          </div>
          <div>
            <dt>App version</dt>
            <dd>
              <code className="mg-data">{APP_VERSION}</code>
            </dd>
          </div>
          {SUPPORT_EMAIL && (
            <div>
              <dt>Support</dt>
              <dd>
                <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
              </dd>
            </div>
          )}
        </dl>
        <ul className="app-linklist">
          <li>
            <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">
              Privacy policy <ExternalIcon size={14} title="(opens in a new tab)" />
            </a>
          </li>
          <li>
            <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">
              Terms of use <ExternalIcon size={14} title="(opens in a new tab)" />
            </a>
          </li>
        </ul>
      </Section>
    </div>
  );
}
