/**
 * Settings → Audio (owned by the app-coach agent): mute, volume with a test cue, voice selection (ElevenLabs
 * voice pack / server voices / device voices), voice commands with the privacy explanation and opt-in, and the
 * current audio status.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CueId } from '@moveguard/core';
import { Banner, Button, Select, SpeakerIcon, Switch } from '@moveguard/ui';
import { VoiceCommandsOptInDialog, voiceProcessingText } from '../../components/VoiceCommandButton';
import {
  createVoiceCommands,
  getAudioCoach,
  getVoiceCommandPrefs,
  getVoicePack,
  setVoiceCommandPrefs,
  subscribeVoiceCommandPrefs,
  voiceCommandsReady,
  type AudioCoachState,
  type TtsProviderKind,
  type VoiceOption,
  type VoicePackManifest,
} from '../../services/audio';
import './AudioSettingsPanel.css';

const TEST_CUES: CueId[] = ['controlled_movement', 'knees_aligned', 'softer_landing', 'nice_landing', 'trunk_steady'];
const DEVICE_DEFAULT = 'device:';

const PROVIDER_NAMES: Record<TtsProviderKind, string> = {
  'elevenlabs-pack': 'ElevenLabs voice',
  elevenlabs: 'ElevenLabs voice',
  device: 'device voice',
  none: 'no voice',
};

function statusText(s: AudioCoachState): string {
  if (s.settings.muted) return 'Coaching is muted.';
  if (s.error) return s.error;
  if (s.speaking) return 'Playing a cue.';
  if (s.needsUnlock) return 'Ready. Audio starts after your next tap, as browsers require.';
  return `Ready, using the ${PROVIDER_NAMES[s.settings.provider]}.`;
}

export default function AudioSettingsPanel() {
  const coach = getAudioCoach();
  const state = useSyncExternalStore(coach.subscribe, coach.getState);
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [pack, setPack] = useState<VoicePackManifest | null>(null);
  const testIndex = useRef(0);
  const volumeId = useId();
  const { settings } = state;

  useEffect(() => {
    let alive = true;
    void getVoicePack()
      .then((m) => {
        if (alive) setPack(m);
        return coach.listVoices();
      })
      .then((v) => alive && setVoices(v));
    return () => {
      alive = false;
    };
  }, [coach]);

  const options = useMemo(() => {
    const list = [{ value: DEVICE_DEFAULT, label: 'Device voice (automatic)' }];
    for (const v of voices ?? []) list.push({ value: `${v.provider}:${v.id}`, label: v.label });
    return list;
  }, [voices]);

  const current = `${settings.provider}:${settings.voiceId ?? ''}`;
  const value = options.some((o) => o.value === current) ? current : DEVICE_DEFAULT;
  const volumePct = Math.round(settings.volume * 100);

  const playTest = () => {
    void coach.unlock();
    coach.stop();
    const cue = TEST_CUES[testIndex.current++ % TEST_CUES.length];
    void coach.speakCue(cue, { interrupt: true });
  };

  return (
    <div className="audio-settings">
      <Switch
        label="Mute coaching"
        description="Turns off spoken cues during assessments and routines. On-screen guidance stays."
        checked={settings.muted}
        onCheckedChange={(muted) => coach.updateSettings({ muted })}
      />

      <div className="audio-settings__volume">
        <label htmlFor={volumeId} className="mg-label">
          Volume
        </label>
        <div className="audio-settings__volume-row">
          <input
            id={volumeId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePct}
            disabled={settings.muted}
            aria-valuetext={`${volumePct} percent`}
            onChange={(e) => coach.updateSettings({ volume: Number(e.target.value) / 100 })}
          />
          <output htmlFor={volumeId} className="mg-data">
            {volumePct}%
          </output>
          <Button variant="secondary" size="sm" iconStart={<SpeakerIcon />} onClick={playTest} disabled={settings.muted || volumePct === 0}>
            Play a test cue
          </Button>
        </div>
      </div>

      <div className="audio-settings__voice">
        <Select
          label="Voice"
          hint={voices === null ? 'Looking for voices on this device…' : undefined}
          value={value}
          options={options}
          disabled={settings.muted}
          onChange={(e) => {
            const v = e.target.value;
            const split = v.indexOf(':');
            const provider = v.slice(0, split) as TtsProviderKind;
            const voiceId = v.slice(split + 1) || null;
            coach.updateSettings({ provider, voiceId });
          }}
        />
        {settings.provider === 'elevenlabs-pack' && pack ? (
          <p className="mg-body-s audio-settings__attribution">{pack.attribution || 'Voice by ElevenLabs'}</p>
        ) : settings.provider === 'elevenlabs' ? (
          <p className="mg-body-s audio-settings__attribution">Voice by ElevenLabs</p>
        ) : (
          <p className="mg-body-s mg-muted">
            Device voices are built into your browser or operating system. Voices marked "online voice" send the cue text
            (never your audio) to the voice provider.
          </p>
        )}
      </div>

      <p className="mg-body-s" role="status">
        <span className="mg-label">Status: </span>
        {statusText(state)}
      </p>
      {state.error && (
        <Banner
          tone="caution"
          action={
            <Button size="sm" variant="secondary" onClick={() => void coach.unlock()}>
              Resume audio
            </Button>
          }
        >
          {state.error}
        </Banner>
      )}

      <VoiceCommandsSetting />
    </div>
  );
}

function VoiceCommandsSetting() {
  const prefs = useSyncExternalStore(subscribeVoiceCommandPrefs, getVoiceCommandPrefs);
  const [probe] = useState(() => createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }));
  const vc = useSyncExternalStore(probe.subscribe, probe.getState);
  const [optIn, setOptIn] = useState(false);
  const ready = voiceCommandsReady(prefs, vc.processing);

  return (
    <div className="audio-settings__commands">
      <Switch
        label="Voice commands"
        description="During a routine, press the microphone button and say pause, resume, next or repeat. Every command also has a button."
        checked={ready}
        disabled={!vc.supported}
        onCheckedChange={(on) => {
          if (!on) setVoiceCommandPrefs({ enabled: false });
          else if (vc.processing === 'browser_service' && !prefs.browserServiceConsent) setOptIn(true);
          else setVoiceCommandPrefs({ enabled: true });
        }}
      />
      <p className="mg-body-s mg-muted">{voiceProcessingText(vc.processing)}</p>
      {vc.permission === 'denied' && (
        <p className="mg-body-s">Microphone access is blocked for this site. Allow it in your browser's site settings to use voice commands.</p>
      )}
      <VoiceCommandsOptInDialog
        open={optIn}
        processing={vc.processing}
        onCancel={() => setOptIn(false)}
        onConfirm={() => {
          setVoiceCommandPrefs({ enabled: true, browserServiceConsent: true });
          setOptIn(false);
        }}
      />
    </div>
  );
}
