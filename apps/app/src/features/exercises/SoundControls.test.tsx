import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioSettings } from '../../services/audio';
import { SoundControls } from './SoundControls';

afterEach(() => cleanup());

function setup(settings: Partial<AudioSettings> = {}) {
  const state = { settings: { muted: false, volume: 0.8, provider: 'device' as const, voiceId: null, ...settings } };
  const coach = { unlock: vi.fn(async () => undefined), stop: vi.fn(), updateSettings: vi.fn() };
  render(<SoundControls coach={coach} state={state} />);
  return coach;
}

describe('routine player sound controls', () => {
  it('turns spoken cues off (stopping speech) and back on (inside the tap, so audio may play)', () => {
    const coach = setup();
    fireEvent.click(screen.getByRole('switch', { name: /spoken cues/i }));
    expect(coach.stop).toHaveBeenCalled();
    expect(coach.updateSettings).toHaveBeenCalledWith({ muted: true });
    cleanup();
    const muted = setup({ muted: true });
    fireEvent.click(screen.getByRole('switch', { name: /spoken cues/i }));
    expect(muted.unlock).toHaveBeenCalled();
    expect(muted.updateSettings).toHaveBeenCalledWith({ muted: false });
  });

  it('sets the volume, and disables it while cues are off', () => {
    const coach = setup();
    const slider = screen.getByLabelText('Volume') as HTMLInputElement;
    expect(slider.value).toBe('80');
    expect(screen.getByText('80%')).toBeTruthy();
    fireEvent.change(slider, { target: { value: '35' } });
    expect(coach.updateSettings).toHaveBeenCalledWith({ volume: 0.35 });
    cleanup();
    setup({ muted: true });
    expect((screen.getByLabelText('Volume') as HTMLInputElement).disabled).toBe(true);
  });
});
