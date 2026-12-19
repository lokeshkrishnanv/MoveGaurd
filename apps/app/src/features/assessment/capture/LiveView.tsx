/** The live camera screen: full-bleed preview with skeleton and framing guide, plus the guidance panel. */
import { useEffect, useRef } from 'react';
import {
  Banner,
  BatteryLowIcon,
  Button,
  CameraSwitchIcon,
  ChevronLeftIcon,
  PauseIcon,
  PlayIcon,
  ProgressBar,
  ReplayIcon,
  Select,
  SpeakerIcon,
  SpeakerOffIcon,
} from '@moveguard/ui';
import SkeletonOverlay from '../../../components/SkeletonOverlay';
import VoiceCommandButton from '../../../components/VoiceCommandButton';
import type { VoiceCommand } from '../../../services/audio/types';
import { formatModelProgress } from '../../../services/pose/model';
import { BodyPositionGuide, BodyPositionLabel } from './BodyPositionGuide';
import type { CaptureController, CaptureSnapshot } from './controller';
import { confidenceLevel, formatClock, repsSaved, RUN_RESTART_NOTE, RUN_RESTARTED } from './copy';
import { FramingGuide } from './FramingGuide';
import { isLivePhase } from './machine';
import { firstWarning, QualityChecklist } from './QualityChecklist';

const VOICE_COMMANDS: VoiceCommand[] = ['pause', 'resume', 'repeat', 'stop'];
const BODY_CHECKS = ['person_present', 'full_body', 'distance', 'framing'] as const;

function Chip({ label, value }: { label: string; value: number | null }) {
  const level = value === null ? null : confidenceLevel(value);
  return (
    <span className={`cap-chip${level ? ` cap-chip--${level.toLowerCase()}` : ''}`}>
      <span className="cap-chip__label">{label}</span>
      <span className="cap-chip__value">{value === null ? 'No data' : `${level} ${Math.round(value * 100)}%`}</span>
    </span>
  );
}

function PhaseHeading({ snap }: { snap: CaptureSnapshot }) {
  const { state } = snap;
  const ref = useRef<HTMLHeadingElement>(null);
  const text = (() => {
    switch (state.phase) {
      case 'requesting':
        return 'Waiting for the camera';
      case 'initializing_camera':
        return 'Preparing the camera';
      case 'loading_model':
        return 'Loading the movement model';
      case 'setup':
        return 'Camera setup';
      case 'revalidating':
        return 'Check the camera again';
      case 'countdown':
        return 'Hold still';
      case 'recording':
        return 'Recording';
      case 'paused':
        return state.pauseReason === 'tracking_lost' ? 'Tracking lost' : 'Paused';
      case 'finishing':
        return 'Saving your assessment';
      default:
        return 'Camera';
    }
  })();
  // Move focus to the new heading on big transitions so screen readers hear the change.
  useEffect(() => {
    if (state.phase === 'paused' || state.phase === 'recording' || state.phase === 'setup' || state.phase === 'revalidating') ref.current?.focus();
  }, [state.phase]);
  return (
    <h1 className="cap-panel__title" ref={ref} tabIndex={-1}>
      {text}
    </h1>
  );
}

export function LiveView(props: {
  controller: CaptureController;
  snap: CaptureSnapshot;
  onExit(): void;
  onStop(): void;
  onStartFresh(): void;
}) {
  const { controller: c, snap } = props;
  const { state, protocol, quality, camera } = snap;
  const phase = state.phase;
  const geometry = { width: camera?.width || 1280, height: camera?.height || 720 };
  const mirrored = camera?.mirrored ?? false;
  const aligned = !!quality && BODY_CHECKS.every((id) => quality.checks.find((x) => x.id === id)?.status === 'pass');
  const primary = quality?.primaryIssue;
  const viewOk = quality?.checks.find((x) => x.id === 'view_angle')?.status === 'pass';
  // No check is failing, but one gives advice (backlight, tilted or moving camera, off-centre, arms out of view).
  const warning = primary ? null : firstWarning(quality);
  const gatePhase = phase === 'setup' || phase === 'revalidating' || (phase === 'paused' && state.pauseReason === 'tracking_lost');
  const running = protocol.type === 'running';
  const countdown = snap.countdownRemainingMs === null ? null : Math.max(1, Math.ceil(snap.countdownRemainingMs / 1000));
  const canSwitch = (phase === 'setup' || phase === 'revalidating' || phase === 'paused' || phase === 'countdown') && snap.devices.length > 1;
  // Audio output changed, or the browser paused audio (an alarm, a call, Siri): offer a tap to turn coaching back on.
  const audioInterrupted =
    snap.audio.available && !snap.audio.muted && (!!snap.audio.error || (snap.audio.needsUnlock && isLivePhase(phase)));
  // Phones: swap front/back by facing mode. Laptops with several webcams (facing unknown): go to the next camera.
  const facing = camera?.facing ?? null;
  const flipLabel = facing === 'environment' ? 'Use front camera' : facing === 'user' ? 'Use back camera' : 'Switch camera';
  const flipCamera = (): void => {
    if (facing) {
      void c.switchCamera();
      return;
    }
    const ids = snap.devices.map((d) => d.deviceId);
    const next = ids[(ids.indexOf(camera?.deviceId ?? '') + 1) % ids.length];
    void c.switchCamera(next);
  };

  const onVoice = (cmd: VoiceCommand): void => {
    if (cmd === 'pause') c.pause();
    else if (cmd === 'resume') {
      if (phase === 'paused' && state.pauseReason === 'user') c.resume();
      else if (phase === 'revalidating' && state.needsConfirm && !state.confirmed) c.confirmResume();
    } else if (cmd === 'repeat') c.repeatCue();
    else if (cmd === 'stop') props.onStop();
  };

  return (
    <div className="cap" data-theme="dark" data-phase={phase}>
      <header className="cap__bar">
        <Button variant="ghost" size="sm" className="cap__exit" iconStart={<ChevronLeftIcon size={18} />} onClick={props.onExit}>
          Exit
        </Button>
        <p className="cap__title">
          {protocol.shortTitle}
          <span className="cap__title-sub"> · tracked on this device</span>
        </p>
        <div className="cap__bar-actions">
          {canSwitch && (
            <Button variant="ghost" size="sm" className="cap__flip" iconStart={<CameraSwitchIcon size={18} />} onClick={flipCamera} aria-label={flipLabel} title={flipLabel}>
              <span className="cap__btn-label">{flipLabel}</span>
              <span className="cap__btn-short" aria-hidden="true">Flip</span>
            </Button>
          )}
          {snap.audio.available && (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={snap.audio.muted}
              iconStart={snap.audio.muted ? <SpeakerOffIcon size={18} /> : <SpeakerIcon size={18} />}
              onClick={() => c.toggleMute()}
            >
              <span className="cap__btn-label">{snap.audio.muted ? 'Sound off' : 'Sound on'}</span>
            </Button>
          )}
          <VoiceCommandButton commands={VOICE_COMMANDS} onCommand={onVoice} compact />
        </div>
      </header>

      <div className="cap__body">
        <div className="cap__stage">
          <video ref={c.attachVideo} className={`cap__video${mirrored ? ' cap__video--mirrored' : ''}`} muted playsInline autoPlay aria-hidden="true" />
          <SkeletonOverlay ref={c.attachOverlay} video={geometry} mirrored={mirrored} className="cap__overlay" />
          {(gatePhase || phase === 'countdown') && <FramingGuide width={geometry.width} height={geometry.height} aligned={aligned} />}
          {gatePhase && <BodyPositionGuide width={geometry.width} height={geometry.height} view={protocol.cameraSetup.view} />}
          {gatePhase && <BodyPositionLabel view={protocol.cameraSetup.view} ok={viewOk} />}
          {phase === 'recording' && (
            <p className="cap__rec">
              <span className="cap__rec-dot" aria-hidden="true" />
              Recording movement <span className="mg-visually-hidden">(body landmarks only, no video)</span>
            </p>
          )}
          {countdown !== null && (
            <div className="cap__countdown" role="timer" aria-live="assertive" aria-atomic="true">
              <span className="cap__countdown-num">{countdown}</span>
              <span className="cap__countdown-label">Recording starts</span>
            </div>
          )}
          {(phase === 'requesting' || phase === 'initializing_camera' || phase === 'loading_model' || phase === 'finishing') && (
            <div className="cap__veil" aria-hidden="true" />
          )}
        </div>

        <aside className="cap__panel" aria-label="Guidance and controls">
          <PhaseHeading snap={snap} />
          <div className="cap-panel__live" role="status" aria-live="polite">
            {phase === 'requesting' && <p className="cap-panel__lead">Your browser will ask to use the camera. Choose Allow.</p>}
            {phase === 'initializing_camera' && <p className="cap-panel__lead">Preparing the camera…</p>}
            {phase === 'loading_model' && (
              <>
                {snap.modelProgress && snap.modelProgress.total ? (
                  <ProgressBar
                    value={Math.min(snap.modelProgress.loaded, snap.modelProgress.total)}
                    max={snap.modelProgress.total}
                    label={snap.modelProgress.fromCache ? 'Loading the movement model from this device' : 'Downloading the movement model'}
                    valueText={formatModelProgress(snap.modelProgress)}
                  />
                ) : (
                  <p className="cap-panel__lead">
                    {snap.modelProgress ? `Loading the movement model (${formatModelProgress(snap.modelProgress)})` : 'Loading the movement model…'}
                  </p>
                )}
                {snap.modelProgress && snap.modelProgress.total !== null && snap.modelProgress.loaded >= snap.modelProgress.total && (
                  <p className="cap-panel__note">Starting pose tracking…</p>
                )}
              </>
            )}

            {gatePhase && (
              <div className="cap-issue">
                {phase === 'paused' && (
                  <p className="cap-panel__lead">Tracking lost. Step back into view. {running ? RUN_RESTART_NOTE : repsSaved(snap.completedReps)}</p>
                )}
                {snap.geometryMismatch && phase === 'revalidating' ? (
                  <p className="cap-issue__text">This camera’s picture shape differs from the one used earlier, so the recordings cannot be combined.</p>
                ) : primary ? (
                  <>
                    <p className="cap-issue__text">{primary.message}</p>
                    {primary.fix && <p className="cap-issue__fix">{primary.fix}</p>}
                  </>
                ) : quality && quality.allRequiredPass ? (
                  <>
                    <p className="cap-issue__text">{warning ? 'Required checks passed' : 'All checks passed'}</p>
                    <p className="cap-issue__fix">
                      {state.needsConfirm && !state.confirmed ? 'Confirm below when you are ready to continue.' : 'Hold still in the starting position.'}
                    </p>
                    <ProgressBar value={Math.min(1500, snap.passingForMs)} max={1500} label="Steady time" hideLabel showValue={false} size="sm" />
                    {warning && (
                      <p className="cap-issue__tip">
                        <span className="cap-issue__tip-label">{warning.message}.</span> {warning.fix}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="cap-issue__text">Looking for you…</p>
                )}
              </div>
            )}

            {phase === 'countdown' && <p className="cap-issue__text">Hold still. Recording starts in {countdown}.</p>}

            {(phase === 'recording' || (phase === 'paused' && state.pauseReason === 'user')) && (
              <div className="cap-reps">
                {running ? (
                  <>
                    <p className="cap-reps__count">
                      {formatClock(snap.recordingMs)} <span className="cap-reps__of">of {formatClock(snap.targetMs ?? 30_000)}</span>
                    </p>
                    <p className="cap-reps__sub">{snap.completedReps} foot strikes detected</p>
                    <ProgressBar value={Math.min(snap.recordingMs, snap.targetMs ?? 30_000)} max={snap.targetMs ?? 30_000} label="Running time" valueText={`${formatClock(snap.recordingMs)} of ${formatClock(snap.targetMs ?? 30_000)}`} size="sm" />
                  </>
                ) : (
                  <>
                    {/* A rep finished in the short tail after the last one still counts for the analysis, not on screen. */}
                    <p className="cap-reps__count">
                      {Math.min(snap.completedReps, snap.requiredReps)} <span className="cap-reps__of">of {snap.requiredReps}</span>
                    </p>
                    <ProgressBar
                      value={Math.min(snap.completedReps, snap.requiredReps)}
                      max={snap.requiredReps}
                      label="Reps completed"
                      valueText={`${Math.min(snap.completedReps, snap.requiredReps)} of ${snap.requiredReps} reps`}
                      size="sm"
                    />
                  </>
                )}
                {snap.completing && <p className="cap-panel__lead">All reps recorded. Finishing…</p>}
                {phase === 'paused' &&
                  (running ? (
                    <p className="cap-panel__lead">{RUN_RESTART_NOTE} The camera checks run again first.</p>
                  ) : (
                    <p className="cap-panel__lead">{repsSaved(snap.completedReps)} Resume when you are ready; the camera checks run again first.</p>
                  ))}
                {phase === 'recording' && running && snap.runRestarted && <p className="cap-panel__hint">{RUN_RESTARTED}</p>}
                {phase === 'recording' && snap.movementHint && (
                  <p className="cap-panel__hint cap-panel__hint--move" role="status">
                    {snap.movementHint}
                  </p>
                )}
                {phase === 'recording' && snap.lastCue && <p className="cap-cue">{snap.lastCue.text}</p>}
                <p className="cap-panel__note">
                  Time {formatClock(snap.recordingMs)} · limit {formatClock(snap.maxDurationMs)}
                </p>
              </div>
            )}

            {phase === 'finishing' && <p className="cap-panel__lead">Saving the recorded landmarks on this device…</p>}
          </div>

          <div className="cap-panel__actions">
            {phase === 'revalidating' && state.needsConfirm && !state.confirmed && !snap.geometryMismatch && (
              <Button variant="primary" fullWidth onClick={() => c.confirmResume()}>
                {state.gateOpen ? 'Continue assessment' : 'Continue once the checks pass'}
              </Button>
            )}
            {snap.geometryMismatch && phase === 'revalidating' && (
              <Button variant="primary" fullWidth onClick={props.onStartFresh}>
                Start a fresh assessment
              </Button>
            )}
            {phase === 'recording' && (
              <Button variant="secondary" iconStart={<PauseIcon size={18} />} onClick={() => c.pause()}>
                Pause
              </Button>
            )}
            {phase === 'countdown' && (
              <Button variant="secondary" iconStart={<PauseIcon size={18} />} onClick={() => c.pause()}>
                {state.hasRecording ? 'Pause' : 'Cancel countdown'}
              </Button>
            )}
            {phase === 'paused' && state.pauseReason === 'user' && (
              <Button variant="primary" iconStart={<PlayIcon size={18} />} onClick={() => c.resume()}>
                Resume
              </Button>
            )}
            {phase === 'paused' && state.pauseReason === 'tracking_lost' && (
              <Button variant="secondary" iconStart={<PauseIcon size={18} />} onClick={() => c.pause()}>
                Pause
              </Button>
            )}
            {state.hasRecording && (phase === 'recording' || phase === 'paused' || phase === 'revalidating') && (
              <Button variant="ghost" onClick={props.onStop}>
                Finish
              </Button>
            )}
            {(gatePhase || phase === 'recording' || phase === 'countdown') && (snap.lastCue || primary) && (
              <Button variant="ghost" iconStart={<ReplayIcon size={18} />} onClick={() => c.repeatCue()}>
                Repeat instruction
              </Button>
            )}
          </div>

          {snap.lowBattery && (
            <Banner tone="caution" title={`Battery low (${Math.round(snap.lowBattery.level * 100)}%)`}>
              <span className="cap-inline-icon" aria-hidden="true">
                <BatteryLowIcon size={16} />
              </span>
              Plug in your device so the assessment is not cut short{snap.modelVariant === 'full' ? ', or switch to the lighter model' : ''}.
            </Banner>
          )}
          {snap.lowFps && (
            <Banner
              tone="caution"
              title={`Tracking is running slowly (${snap.lowFps.fps} frames per second)`}
              action={
                snap.modelVariant === 'full' && phase !== 'recording' && phase !== 'countdown' ? (
                  <Button size="sm" variant="secondary" onClick={() => c.useModel('lite')}>
                    Use the lighter model
                  </Button>
                ) : undefined
              }
            >
              Your device may be saving power. Plugging it in or closing other apps can help.
            </Banner>
          )}
          {snap.saveWarning && <Banner tone="attention">{snap.saveWarning}</Banner>}
          {audioInterrupted && (
            <Banner
              tone="caution"
              action={
                <Button size="sm" variant="secondary" iconStart={<SpeakerIcon size={16} />} onClick={() => c.unlockAudio()}>
                  Resume coaching
                </Button>
              }
            >
              {snap.audio.error ?? 'Voice coaching is paused.'}
            </Banner>
          )}
          {snap.screenAwake === 'unavailable' && (gatePhase || phase === 'countdown' || phase === 'recording') && (
            <p className="cap-panel__hint" data-testid="screen-awake-note">
              This browser cannot keep the screen on. Turn off auto-lock for the assessment so the screen does not lock mid-set.
            </p>
          )}

          {(gatePhase || phase === 'countdown' || phase === 'recording' || phase === 'paused') && (
            <>
              <div className="cap-chips">
                <Chip label="Tracking" value={snap.tracking && snap.tracking.status !== 'no_person' ? snap.tracking.confidence : null} />
                {phase === 'recording' && snap.tracking?.unsure && (
                  <span className="cap-chip cap-chip--unsure" role="status">
                    <span className="cap-chip__label">Tracking unsure</span>
                    <span className="cap-chip__value">not counted</span>
                  </span>
                )}
                <Chip label="Lower limbs" value={snap.tracking && snap.tracking.status !== 'no_person' ? snap.tracking.lowerLimbConfidence : null} />
                <span className="cap-chip" data-frames={snap.perf.frames}>
                  <span className="cap-chip__label">Speed</span>
                  <span className="cap-chip__value">
                    {snap.perf.fps} fps · {snap.perf.latencyMs} ms
                  </span>
                </span>
              </div>
              {phase !== 'recording' && <QualityChecklist report={quality} />}
            </>
          )}

          {canSwitch && (
            <div className="cap-panel__camera">
              <Select
                label="Camera"
                value={camera?.deviceId ?? ''}
                options={snap.devices.map((d) => ({ value: d.deviceId, label: d.label }))}
                onChange={(e) => void c.switchCamera(e.target.value)}
              />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
