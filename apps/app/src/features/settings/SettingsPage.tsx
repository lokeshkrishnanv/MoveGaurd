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
import { countUnfinishedSessions } from '../dashboard/records';
import { LandingLink } from '../../components/LandingLink';
import { APP_VERSION, SUPPORT_EMAIL } from '../../config';
import { UNREACHABLE_STATUS, getAiService, type AiStatus } from '../../services/ai';
import { getVoicePack } from '../../services/audio';
import { AuthError, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { clearAiCoachAck, readAiCoachAck } from '../../services/data/aiCoachConsent';
import { noteDeviceDataDeleted } from '../../services/data/deviceData';
import { downloadBlob, exportFileName } from '../../services/data/download';
import { ACTIVITY_CONTEXTS, MAX_ACTIVITY_CONTEXTS, displayNameError, normalizeDisplayName } from '../../services/data/profile';
import { storagePersistence, storagePersistenceText, type StoragePersistence } from '../../services/data/storagePersistence';
import { userMessage } from '../../services/data/userMessage';
import AudioSettingsPanel from './AudioSettingsPanel';
import { ACTIVITY_LABELS, EXPERIENCE_OPTIONS } from './profileOptions';
import { REPLAN_TEXT, replanForExperience } from './replanRoutine';
import { explanationsText, voiceCoachingText } from './scoringText';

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
    const levelChanged = experience !== profile.experienceLevel;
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
      // The planner reads the saved level, so the current routine is planned again straight away.
      const replanNote = levelChanged ? REPLAN_TEXT[await replanForExperience(repo)] : null;
      toast.show({ title: 'Profile saved', ...(replanNote ? { body: replanNote } : {}), tone: 'success' });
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
        hint="Used to choose how hard the exercises in your routine are. Saving a new level updates your current routine."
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

/** AI services as reported by the hosted app's functions (unreachable on a local preview). */
function useAiStatus(): AiStatus | null {
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    let alive = true;
    getAiService()
      .getStatus()
      .then(
        (s) => alive && setStatus(s),
        () => alive && setStatus(UNREACHABLE_STATUS),
      );
    return () => {
      alive = false;
    };
  }, []);
  return status;
}

const ACK_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function AiCoachFact() {
  const [ack, setAck] = useState(readAiCoachAck);
  return (
    <>
      Runs only when you press Explain, Ask or Listen on a results page. Explain and Ask send an anonymous summary of that
      assessment (type and camera view, score, category and confidence, movement findings and measured values, whether you
      reported pain, routine exercises) and your question to MoveGuard&apos;s server, which passes them to Google Gemini.
      Listen sends the coach&apos;s text to ElevenLabs. Never sent: video, body landmarks, the replay, your name or profile,
      dates or record IDs. MoveGuard&apos;s server does not store these requests; Google and ElevenLabs process them under
      their own terms.
      <span className="app-facts__more">
        {ack ? (
          <>
            You read the AI coach notice on {ACK_DATE.format(new Date(ack.acceptedAt))}.{' '}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                clearAiCoachAck();
                setAck(null);
              }}
            >
              Show the notice again
            </Button>
          </>
        ) : (
          'A notice explains this again before the first request.'
        )}
      </span>
    </>
  );
}

/** Device-only mode: whether the browser keeps this data until it is deleted (asked once after onboarding). */
function StorageFact() {
  const [state, setState] = useState<StoragePersistence | null>(null);
  useEffect(() => {
    let live = true;
    void storagePersistence().then((s) => {
      if (live) setState(s);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!state) return null;
  return (
    <div>
      <dt>Storage in this browser</dt>
      <dd>{storagePersistenceText(state)}</dd>
    </div>
  );
}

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
        // A MoveGuard error type, so userMessage shows this text instead of the generic failure.
        if (!password) throw new AuthError('invalid_credentials', 'Enter your password to confirm.');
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
              ? 'Stored only in this browser on this device. MoveGuard has no account or server copy of them.'
              : 'Stored with your MoveGuard account on the MoveGuard server, together with body keypoints (not video).'}
          </dd>
        </div>
        {isLocal && <StorageFact />}
        <div>
          <dt>AI coach (optional)</dt>
          <dd>
            <AiCoachFact />
          </dd>
        </div>
        <div>
          <dt>Voice commands (optional)</dt>
          <dd>
            Use your browser&apos;s speech recognition. Each press of the microphone button listens for a few seconds, never
            continuously. Some browsers send that short recording to their own online speech service; MoveGuard asks before
            using one.
          </dd>
        </div>
        <div>
          <dt>Page visits</dt>
          <dd>
            Counted with Vercel Web Analytics as anonymous page views, without cookies. Identifiers, campaign parameters and
            share links are removed from page addresses first.
          </dd>
        </div>
        <div>
          <dt>Capture sessions</dt>
          <dd>
            Kept in this browser so an interrupted assessment can be resumed. Once an assessment is analysed, its body
            keypoints are removed from this store; deleting the assessment removes the rest.
          </dd>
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
  const ai = useAiStatus();
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [voicePack, setVoicePack] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getVoicePack().then(
      (pack) => alive && setVoicePack(pack !== null),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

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
        <dd>{explanationsText(caps, ai)}</dd>
      </div>
      <div>
        <dt>Voice coaching</dt>
        <dd>{voiceCoachingText(caps, ai, voicePack)}</dd>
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
  /** Recordings on this device not yet saved to the account; sign-out deletes them (services/session owner scope). */
  const [unsavedRecordings, setUnsavedRecordings] = useState(0);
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

  const requestSignOut = async () => {
    const pending = await countUnfinishedSessions();
    if (pending > 0) setUnsavedRecordings(pending);
    else await signOut();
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
        <Button variant="ghost" onClick={() => void requestSignOut()} loading={signingOut} loadingText="Signing out">
          Sign out
        </Button>
      </div>
      <ConfirmDialog
        open={unsavedRecordings > 0}
        title="Sign out and delete unsaved recordings?"
        description={
          unsavedRecordings === 1
            ? 'One recording on this device has not been saved to your account yet. Signing out deletes it from this device. Cancel and open it from the dashboard to finish or recover it first.'
            : `${unsavedRecordings} recordings on this device have not been saved to your account yet. Signing out deletes them from this device. Cancel and open them from the dashboard to finish or recover them first.`
        }
        destructive
        confirmLabel="Sign out anyway"
        busyLabel="Signing out"
        onConfirm={async () => {
          setUnsavedRecordings(0);
          await signOut();
        }}
        onCancel={() => setUnsavedRecordings(0)}
      />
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
            ? 'Your profile, assessments and settings are stored in this browser on this device.'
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
            <dd>{isLocal ? 'On this device only. No account; your data is stored in this browser.' : 'MoveGuard account'}</dd>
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
            <LandingLink path="/privacy" newTab>
              Privacy policy <ExternalIcon size={14} title="(opens in a new tab)" />
            </LandingLink>
          </li>
          <li>
            <LandingLink path="/terms" newTab>
              Terms of use <ExternalIcon size={14} title="(opens in a new tab)" />
            </LandingLink>
          </li>
        </ul>
      </Section>
    </div>
  );
}
