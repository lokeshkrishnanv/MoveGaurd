import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PoseReplay } from './PoseReplay';
import { buildTimeline, clampFrame, estimateFloorY, formatSeconds, frameIndexAt, nearestFrameIndex } from './replayModel';
import { standingPoseFlat } from './test-helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FRAMES = 12;
const fps = 30;
const t = Array.from({ length: FRAMES }, (_, i) => 1000 + Math.round((i * 1000) / fps));
const landmarks = Array.from({ length: FRAMES }, (_, i) => (i === 4 || i === 5 ? null : standingPoseFlat({ dy: i * 0.002 })));
const video = { width: 640, height: 480, mirrored: false };
const keyFrames = [
  { t: t[3], label: 'Initial contact', kind: 'initial_contact', side: 'left' as const },
  { t: t[8], label: 'Peak knee-in', kind: 'peak_knee_in' },
];

function renderReplay(extra: Partial<Parameters<typeof PoseReplay>[0]> = {}) {
  return render(
    <PoseReplay fps={fps} t={t} landmarks={landmarks} keyFrames={keyFrames} video={video} label="Skeleton replay" {...extra} />,
  );
}

describe('PoseReplay', () => {
  it('scrubs frame by frame with the keyboard', async () => {
    const user = userEvent.setup();
    renderReplay();
    const slider = screen.getByRole('slider', { name: 'Replay position' }) as HTMLInputElement;
    expect(slider.value).toBe('0');
    slider.focus();

    await user.keyboard('{ArrowRight}');
    expect(slider.value).toBe('1');
    expect(slider.getAttribute('aria-valuetext')).toContain('frame 2 of 12');

    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(slider.value).toBe('3');
    expect(slider.getAttribute('aria-valuetext')).toContain('Initial contact');

    await user.keyboard('{ArrowLeft}');
    expect(slider.value).toBe('2');

    await user.keyboard('{End}');
    expect(slider.value).toBe('11');
    await user.keyboard('{ArrowRight}');
    expect(slider.value).toBe('11');

    await user.keyboard('{Home}');
    expect(slider.value).toBe('0');
    await user.keyboard('{PageUp}');
    expect(slider.value).toBe('10');
    await user.keyboard('{PageDown}');
    expect(slider.value).toBe('0');
  });

  it('shows the time readout and updates it while scrubbing', async () => {
    const user = userEvent.setup();
    renderReplay();
    const slider = screen.getByRole('slider', { name: 'Replay position' });
    const total = formatSeconds(t[FRAMES - 1] - t[0]);
    expect(screen.getByText(`0.00 s / ${total}`)).toBeTruthy();
    slider.focus();
    await user.keyboard('{End}');
    expect(screen.getByText(`${total} / ${total}`)).toBeTruthy();
  });

  it('says "No pose detected" on frames without a pose', async () => {
    const user = userEvent.setup();
    renderReplay();
    expect(screen.queryByText('No pose detected')).toBeNull();
    const slider = screen.getByRole('slider', { name: 'Replay position' });
    slider.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(screen.getByText('No pose detected')).toBeTruthy();
    expect(slider.getAttribute('aria-valuetext')).toContain('no pose detected');
  });

  it('steps with the frame buttons and jumps to key frames', async () => {
    const user = userEvent.setup();
    renderReplay();
    const slider = screen.getByRole('slider', { name: 'Replay position' }) as HTMLInputElement;
    const back = screen.getByRole('button', { name: 'Previous frame' }) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Next frame' }));
    expect(slider.value).toBe('1');
    expect(back.disabled).toBe(false);

    const chip = screen.getByRole('button', { name: /Peak knee-in/ });
    await user.click(chip);
    expect(slider.value).toBe('8');
    expect(chip.getAttribute('aria-current')).toBe('true');
  });

  it('switches playback speed with pressed-state buttons', async () => {
    const user = userEvent.setup();
    renderReplay();
    const group = screen.getByRole('group', { name: 'Playback speed' });
    const quarter = screen.getByRole('button', { name: '0.25×' });
    const full = screen.getByRole('button', { name: '1×' });
    expect(group.contains(quarter)).toBe(true);
    expect(full.getAttribute('aria-pressed')).toBe('true');
    await user.click(quarter);
    expect(quarter.getAttribute('aria-pressed')).toBe('true');
    expect(full.getAttribute('aria-pressed')).toBe('false');
  });

  it('plays and pauses, and stops at the end', async () => {
    const user = userEvent.setup();
    renderReplay();
    const play = screen.getByRole('button', { name: 'Play replay' });
    await user.click(play);
    expect(screen.getByRole('button', { name: 'Pause replay' })).toBeTruthy();
    // Let the animation frames run past the end of the 0.37 s clip.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });
    const slider = screen.getByRole('slider', { name: 'Replay position' }) as HTMLInputElement;
    expect(slider.value).toBe(String(FRAMES - 1));
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeTruthy();
  });

  it('does not autoplay when the user prefers reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    renderReplay({ autoPlay: true });
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeTruthy();
  });

  it('renders an honest empty state and disables play for a single frame', () => {
    const { unmount } = render(<PoseReplay fps={30} t={[]} landmarks={[]} video={video} label="Empty replay" />);
    expect(screen.getByText('No replay data')).toBeTruthy();
    unmount();
    render(<PoseReplay fps={30} t={[0]} landmarks={[standingPoseFlat()]} video={video} label="One frame" />);
    expect((screen.getByRole('button', { name: 'Play replay' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('replay timeline helpers', () => {
  it('uses t when consistent and fps otherwise', () => {
    expect(buildTimeline([100, 133, 167], 3, 30)).toEqual([0, 33, 67]);
    expect(buildTimeline([100, 90, 167], 3, 20)).toEqual([0, 50, 100]);
    expect(buildTimeline(undefined, 2, 0)).toEqual([0, 1000 / 30]);
  });

  it('finds frames by time', () => {
    const times = [0, 33, 67, 100];
    expect(frameIndexAt(times, -5)).toBe(0);
    expect(frameIndexAt(times, 34)).toBe(1);
    expect(frameIndexAt(times, 100)).toBe(3);
    expect(frameIndexAt(times, 1000)).toBe(3);
    expect(nearestFrameIndex(times, 60)).toBe(2);
    expect(clampFrame(9, 4)).toBe(3);
    expect(clampFrame(-1, 4)).toBe(0);
  });

  it('estimates the floor from visible feet only', () => {
    const frames = [standingPoseFlat(), null, standingPoseFlat({ dy: 0.01 })];
    expect(estimateFloorY(frames)).toBeCloseTo(0.94);
    expect(estimateFloorY([standingPoseFlat({ visibility: 0.1 })])).toBeNull();
  });
});
