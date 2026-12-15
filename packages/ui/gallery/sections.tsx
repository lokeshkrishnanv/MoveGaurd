/** Gallery sections (dev tool). Demo actions only change gallery state; nothing is saved or sent anywhere. */
import { useState, type ComponentType, type ReactNode } from 'react';
import {
  Accordion,
  Banner,
  Button,
  Checkbox,
  ConfirmDialog,
  CopyButton,
  Dialog,
  Disclosure,
  EmptyState,
  ErrorBoundary,
  ErrorState,
  FormField,
  IconButton,
  Kbd,
  LiveRegion,
  LoadingScreen,
  Logo,
  OfflineIndicator,
  ProgressBar,
  RadioGroup,
  SegmentedControl,
  Select,
  Steps,
  Switch,
  TextField,
  Tooltip,
  VisuallyHidden,
  useToast,
} from '../src/components/index';
import { clearConsent, openConsentPreferences, useConsent } from '../src/consent/index';
import { ArrowRightIcon, CloseIcon, CopyIcon, MicIcon, MicOffIcon, SettingsIcon } from '../src/icons/index';
import { ToggleLab } from './ToggleLab';

function Demo({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <figure className={wide ? 'gallery-demo gallery-demo--wide' : 'gallery-demo'}>
      <figcaption className="mg-eyebrow">{label}</figcaption>
      <div className="gallery-demo__body">{children}</div>
    </figure>
  );
}

function BrandSection() {
  return (
    <div className="gallery-grid">
      <Demo label="Logo variants">
        <div className="gallery-stack">
          <Logo variant="lockup" size={40} />
          <Logo variant="wordmark" size={32} />
          <div className="gallery-row">
            <Logo variant="mark" size={56} />
            <Logo variant="mark" size={32} />
            <Logo variant="mark" size={20} />
          </div>
        </div>
      </Demo>
      <Demo label="Loading screen, unknown duration">
        <div className="gallery-frame">
          <LoadingScreen status="Preparing your camera" />
        </div>
      </Demo>
      <Demo label="Loading screen, measured progress">
        <div className="gallery-frame">
          <LoadingScreen status="Loading the pose model" value={4.2} max={9.1} valueText="4.2 MB of 9.1 MB" progressLabel="Model download" />
        </div>
      </Demo>
    </div>
  );
}

function ButtonsSection() {
  const [muted, setMuted] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = () => {
    setSaving(true);
    window.setTimeout(() => setSaving(false), 1600);
  };
  return (
    <div className="gallery-stack">
      <Demo label="Variants">
        <div className="gallery-row">
          <Button>Start assessment</Button>
          <Button variant="secondary">View history</Button>
          <Button variant="ghost">Skip for now</Button>
          <Button variant="danger">Delete session</Button>
        </div>
      </Demo>
      <Demo label="Sizes, icons, link">
        <div className="gallery-row">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
          <Button variant="secondary" href="?section=forms" iconEnd={<ArrowRightIcon />}>
            Go to form controls
          </Button>
        </div>
      </Demo>
      <Demo label="States">
        <div className="gallery-row">
          <Button loading={saving} loadingText="Saving" onClick={save} data-demo="save">
            Save changes
          </Button>
          <Button loading loadingText="Uploading">
            Upload
          </Button>
          <Button disabled>Disabled</Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
        </div>
      </Demo>
      <Demo label="Icon buttons and copy">
        <div className="gallery-row">
          <IconButton label="Close panel" icon={<CloseIcon />} />
          <IconButton label="Settings" icon={<SettingsIcon />} variant="secondary" tooltip />
          <IconButton
            label="Mute voice coach"
            icon={muted ? <MicOffIcon /> : <MicIcon />}
            variant="secondary"
            pressed={muted}
            onClick={() => setMuted((m) => !m)}
          />
          <IconButton label="Copy" icon={<CopyIcon />} size="sm" variant="secondary" />
          <IconButton label="Settings" icon={<SettingsIcon />} size="lg" variant="primary" />
          <CopyButton text="MoveGuard UI gallery sample text" label="Copy sample text" />
          <CopyButton text="MoveGuard UI gallery sample text" label="Copy sample text" iconOnly />
        </div>
      </Demo>
    </div>
  );
}

function FormsSection() {
  const [range, setRange] = useState('30d');
  return (
    <div className="gallery-grid gallery-grid--forms">
      <div className="gallery-stack">
        <TextField label="Display name" hint="Shown on your dashboard. Any name works." defaultValue="Sam" />
        <TextField label="Email" type="email" defaultValue="sam@" error="Enter an email address like name@example.com." />
        <TextField label="Password" type="password" hint="At least 12 characters." defaultValue="correct horse" autoComplete="new-password" />
        <TextField label="Training notes" optional placeholder="Optional" />
        <TextField label="Disabled field" defaultValue="Not editable" disabled />
      </div>
      <div className="gallery-stack">
        <Select
          label="Camera"
          placeholder="Choose a camera"
          options={[
            { value: 'front', label: 'Front camera' },
            { value: 'rear', label: 'Rear camera (recommended)' },
          ]}
        />
        <Select label="Units" error="Choose the units for your measurements." options={[{ value: 'metric', label: 'Metric (cm)' }]} />
        <FormField label="Height (cm)" hint="Used only to scale distances on this device." optional>
          {(control) => (
            <div className="mg-input" style={{ maxWidth: 'calc(6ch + 2.75em)' }}>
              <input {...control} className="mg-input__control" inputMode="numeric" defaultValue="178" />
            </div>
          )}
        </FormField>
        <Checkbox label="I understand MoveGuard is a screening tool, not a diagnosis" defaultChecked />
        <Checkbox label="Select all exercises" indeterminate hint="2 of 5 selected" />
        <Checkbox label="I agree to the Terms" error="Agree to the Terms to create an account." />
        <Checkbox label="Disabled option" disabled />
      </div>
      <div className="gallery-stack">
        <RadioGroup
          label="Experience level"
          defaultValue="intermediate"
          options={[
            { value: 'beginner', label: 'Beginner', description: 'New to structured training' },
            { value: 'intermediate', label: 'Intermediate', description: 'Train regularly' },
            { value: 'advanced', label: 'Advanced', description: 'Competitive or coached' },
            { value: 'other', label: 'Prefer not to say', disabled: true },
          ]}
        />
        <Switch label="Voice coaching" description="Spoken cues during an assessment." defaultChecked showState />
        <Switch label="Compact charts" size="sm" />
        <SegmentedControl
          label="Range"
          value={range}
          onChange={setRange}
          options={[
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' },
            { value: '90d', label: '90 days' },
            { value: 'all', label: 'All' },
          ]}
        />
        <SegmentedControl
          aria-label="View"
          size="sm"
          options={[
            { value: 'chart', label: 'Chart' },
            { value: 'table', label: 'Table' },
          ]}
        />
      </div>
    </div>
  );
}

function OverlaysSection() {
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fakeDelete = () =>
    new Promise<void>((resolve) => {
      window.setTimeout(() => {
        resolve();
        setConfirmOpen(false);
        toast.show({ tone: 'info', title: 'Gallery demo', body: 'Nothing was deleted.' });
      }, 900);
    });
  return (
    <div className="gallery-stack">
      <Demo label="Dialog and confirmation">
        <div className="gallery-row">
          <Button variant="secondary" onClick={() => setDialogOpen(true)} data-demo="open-dialog">
            Open dialog
          </Button>
          <Button variant="danger" onClick={() => setConfirmOpen(true)} data-demo="open-confirm">
            Delete all data
          </Button>
        </div>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Place your phone"
          description="Stand the phone upright about 2.5 metres away, at hip height, so your whole body is in view."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialogOpen(false)}>
                Not now
              </Button>
              <Button onClick={() => setDialogOpen(false)}>I am in position</Button>
            </>
          }
        >
          <TextField label="Camera distance (m)" defaultValue="2.5" widthChars={4} />
        </Dialog>
        <ConfirmDialog
          open={confirmOpen}
          destructive
          title="Delete all your data?"
          description="This permanently removes every assessment, measurement and report stored for your account. It cannot be undone."
          confirmLabel="Delete everything"
          busyLabel="Deleting"
          confirmPhrase="DELETE"
          onConfirm={fakeDelete}
          onCancel={() => setConfirmOpen(false)}
        />
      </Demo>
      <Demo label="Tooltip">
        <div className="gallery-row">
          <Tooltip content="Measured at the deepest point of each rep.">
            <Button variant="secondary" data-demo="tooltip">
              Knee angle
            </Button>
          </Tooltip>
          <Tooltip content="Opens search" placement="bottom">
            <Button variant="ghost">Search</Button>
          </Tooltip>
        </div>
      </Demo>
      <Demo label="Toasts">
        <div className="gallery-row">
          <Button variant="secondary" data-demo="toast-success" onClick={() => toast.show({ tone: 'success', title: 'Assessment saved', body: 'Your results are ready.' })}>
            Success toast
          </Button>
          <Button variant="secondary" onClick={() => toast.show({ tone: 'info', title: 'Voice coaching is on' })}>
            Info toast
          </Button>
          <Button variant="secondary" onClick={() => toast.show({ tone: 'caution', title: 'Low light', body: 'Turn on a light so the camera can see you.' })}>
            Caution toast
          </Button>
          <Button
            variant="secondary"
            data-demo="toast-attention"
            onClick={() =>
              toast.show({
                tone: 'attention',
                title: 'Upload paused',
                body: 'Your session is saved on this device and will upload when you reconnect.',
                action: { label: 'Retry now', onClick: () => toast.show({ tone: 'info', title: 'Gallery demo', body: 'Nothing was uploaded.' }) },
              })
            }
          >
            Attention toast
          </Button>
        </div>
      </Demo>
    </div>
  );
}

function DisclosureSection() {
  return (
    <div className="gallery-grid">
      <Demo label="Disclosure">
        <Disclosure summary="What does a movement screening measure?">
          <p>
            Joint angles, alignment and left and right symmetry during each rep. It suggests patterns worth working on. It does
            not diagnose an injury.
          </p>
        </Disclosure>
        <Disclosure summary="Open by default" defaultOpen>
          <p>Panels animate their height and switch instantly when reduced motion is on.</p>
        </Disclosure>
      </Demo>
      <Demo label="Accordion (Up, Down, Home, End move between headers)">
        <Accordion
          defaultValue={['video']}
          items={[
            { id: 'gallery-faq-video', title: 'Is my video uploaded?', content: <p>No. Video is processed on your device.</p> },
            { id: 'video', title: 'Which camera should I use?', content: <p>The rear camera usually gives a sharper, steadier view.</p> },
            { id: 'gallery-faq-delete', title: 'Can I delete my data?', content: <p>Yes, at any time from Settings.</p> },
          ]}
        />
      </Demo>
    </div>
  );
}

function FeedbackSection() {
  const toast = useToast();
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="gallery-stack">
      <Demo label="Banners" wide>
        <div className="gallery-stack">
          <Banner title="Local mode">Your data stays on this device. Cloud sync is not configured.</Banner>
          <Banner tone="success" title="Profile saved" />
          <Banner tone="caution" title="Low light" action={<Button size="sm" variant="secondary">Check again</Button>}>
            The camera struggles to see your joints. Turn on a light or face a window.
          </Banner>
          {!dismissed && (
            <Banner tone="attention" title="Upload failed" onDismiss={() => setDismissed(true)}>
              Your session is saved on this device. We will try again when you reconnect.
            </Banner>
          )}
          <Banner tone="offline" title="You are offline">
            Assessments still work. Results sync when the connection returns.
          </Banner>
        </div>
      </Demo>
      <div className="gallery-grid">
        <Demo label="Empty state">
          <EmptyState
            eyebrow="Progress"
            title="No assessments yet"
            body={<p>Your first assessment sets the baseline that later sessions are compared with.</p>}
            action={<Button onClick={() => toast.show({ title: 'Gallery demo', body: 'This would open the assessment picker.' })}>Start your first assessment</Button>}
          />
        </Demo>
        <Demo label="Error state">
          <ErrorState
            title="We could not load your results"
            body={<p>Check your connection, then try again. Your saved sessions are not affected.</p>}
            onRetry={() => {
              setRetrying(true);
              window.setTimeout(() => setRetrying(false), 1200);
            }}
            retrying={retrying}
            details="HTTP 503 from /v1/sessions"
          />
        </Demo>
        <Demo label="Offline indicator (inline preview)">
          <div className="gallery-stack">
            <OfflineIndicator position="inline" online={false} />
            <p className="gallery-note">The live indicator appears at the bottom of the window when the browser goes offline.</p>
          </div>
        </Demo>
      </div>
    </div>
  );
}

function ProgressSection() {
  const steps = [
    { id: 'setup', label: 'Setup' },
    { id: 'calibrate', label: 'Calibration' },
    { id: 'squat', label: 'Squats' },
    { id: 'landing', label: 'Jump landing' },
    { id: 'results', label: 'Results' },
  ];
  return (
    <div className="gallery-grid">
      <Demo label="Progress bars (determinate only)">
        <div className="gallery-stack">
          <ProgressBar label="Model download" value={4.2} max={10} valueText="4.2 MB of 10 MB" />
          <ProgressBar label="Reps completed" value={3} max={5} valueText="3 of 5 reps" size="sm" />
          <ProgressBar label="Upload" value={100} />
        </div>
      </Demo>
      <Demo label="Steps, horizontal" wide>
        <Steps steps={steps} current={2} />
      </Demo>
      <Demo label="Steps, vertical">
        <Steps
          orientation="vertical"
          current={1}
          steps={[
            { id: 'a', label: 'Stand in frame', description: 'Whole body visible' },
            { id: 'b', label: 'Hold still', description: 'Three seconds' },
            { id: 'c', label: 'Five squats' },
          ]}
        />
      </Demo>
      <Demo label="Page helpers">
        <p className="gallery-note">
          The thin bar at the top of the window shows scroll progress. The back to top button appears after one screen of
          scrolling. Press Tab on a fresh page to reveal the skip link.
        </p>
      </Demo>
    </div>
  );
}

function UtilitiesSection() {
  const [count, setCount] = useState(0);
  return (
    <div className="gallery-grid">
      <Demo label="Keyboard keys">
        <p>
          Press <Kbd keys={['Ctrl', 'K']} /> to search and <Kbd>Esc</Kbd> to close a dialog.
        </p>
      </Demo>
      <Demo label="Visually hidden text">
        <p>
          This sentence ends with words only screen readers hear.<VisuallyHidden> Hello from the hidden text.</VisuallyHidden>
        </p>
      </Demo>
      <Demo label="Live region">
        <div className="gallery-row">
          <Button variant="secondary" onClick={() => setCount((c) => c + 1)}>
            Count a rep
          </Button>
          <LiveRegion visible className="mg-data" message={count ? `${count} ${count === 1 ? 'rep' : 'reps'} counted` : ''} />
        </div>
      </Demo>
    </div>
  );
}

function Fragile({ explode }: { explode: boolean }) {
  if (explode) throw new Error('Gallery demo: the chart could not read its data');
  return <p>This panel renders normally until you break it.</p>;
}

function ErrorsSection() {
  const [explode, setExplode] = useState(false);
  return (
    <Demo label="Error boundary" wide>
      <div className="gallery-stack">
        <Button variant="secondary" onClick={() => setExplode(true)} disabled={explode} data-demo="throw">
          Throw a render error
        </Button>
        <ErrorBoundary onReset={() => setExplode(false)} headingLevel={3}>
          <Fragile explode={explode} />
        </ErrorBoundary>
      </div>
    </Demo>
  );
}

function ConsentSection() {
  const { decided, attribution, decidedAt } = useConsent();
  return (
    <Demo label="Cookie consent" wide>
      <div className="gallery-stack">
        <p className="mg-data" aria-live="polite">
          {decided ? `Decided ${decidedAt?.slice(0, 10)} · attribution ${attribution ? 'allowed' : 'off'}` : 'Not decided yet (banner shown)'}
        </p>
        <div className="gallery-row">
          <Button variant="secondary" onClick={openConsentPreferences} data-demo="consent-prefs">
            Cookie preferences
          </Button>
          <Button variant="ghost" onClick={clearConsent} data-demo="consent-reset">
            Forget my choice
          </Button>
        </div>
      </div>
    </Demo>
  );
}

export interface GallerySectionDef {
  id: string;
  title: string;
  note?: string;
  Content: ComponentType;
}

export const SECTIONS: GallerySectionDef[] = [
  { id: 'brand', title: 'Brand and loading', Content: BrandSection },
  { id: 'buttons', title: 'Buttons', Content: ButtonsSection },
  { id: 'forms', title: 'Form controls', Content: FormsSection },
  { id: 'overlays', title: 'Dialogs, tooltips, toasts', Content: OverlaysSection },
  { id: 'disclosure', title: 'Disclosure and accordion', Content: DisclosureSection },
  { id: 'feedback', title: 'Banners and states', Content: FeedbackSection },
  { id: 'progress', title: 'Progress', Content: ProgressSection },
  { id: 'utilities', title: 'Utilities', Content: UtilitiesSection },
  { id: 'errors', title: 'Error boundary', Content: ErrorsSection },
  { id: 'consent', title: 'Consent', Content: ConsentSection },
  { id: 'theme', title: 'Theme switch', note: 'Live toggles and frozen frames of the real anime.js timeline.', Content: ToggleLab },
];
