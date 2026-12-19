/**
 * Coaching sound on the routine player: turn spoken cues on or off and set the volume without leaving the routine
 * (the voice itself is chosen in Settings → Audio). Changes are saved for assessments and routines alike.
 */
import { useId } from 'react';
import { Switch } from '@moveguard/ui';
import type { AudioCoach, AudioCoachState } from '../../services/audio';

export interface SoundControlsProps {
  coach: Pick<AudioCoach, 'unlock' | 'stop' | 'updateSettings'>;
  state: Pick<AudioCoachState, 'settings'>;
}

export function SoundControls({ coach, state }: SoundControlsProps) {
  const volumeId = useId();
  const { muted, volume } = state.settings;
  const pct = Math.round(volume * 100);
  return (
    <div className="ex-sound" role="group" aria-label="Coaching sound">
      <Switch
        size="sm"
        label="Spoken cues"
        showState
        checked={!muted}
        onCheckedChange={(on) => {
          // The tap is the user gesture that lets audio play again.
          if (on) void coach.unlock();
          else coach.stop();
          coach.updateSettings({ muted: !on });
        }}
      />
      <div className="ex-sound__volume">
        <label htmlFor={volumeId} className="mg-label">
          Volume
        </label>
        <input
          id={volumeId}
          type="range"
          min={0}
          max={100}
          step={5}
          value={pct}
          disabled={muted}
          aria-valuetext={`${pct} percent`}
          onChange={(e) => coach.updateSettings({ volume: Number(e.target.value) / 100 })}
        />
        <output htmlFor={volumeId} className="mg-data">
          {pct}%
        </output>
      </div>
    </div>
  );
}
