/**
 * Skeleton replay player for recorded or demonstration keypoints (never video).
 * Controls: play/pause, keyboard-accessible scrubber with time readout, frame step back/forward, playback speed
 * (0.25× / 0.5× / 1×) and jump-to-key-frame chips. Null frames show "No pose detected". No autoplay under
 * prefers-reduced-motion.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import type { Side } from '@moveguard/core';
import '../charts/charts.css';
import { cx } from '../charts/internal/cx';
import { usePrefersReducedMotion } from '../charts/internal/hooks';
import { PauseIcon, PlayIcon, StepBackIcon, StepForwardIcon } from '../icons/icons';
import { PoseCanvas } from './PoseCanvas';
import './pose.css';
import {
  REPLAY_SPEEDS,
  buildTimeline,
  clampFrame,
  estimateFloorY,
  formatSeconds,
  frameIndexAt,
  isPoseFrame,
  nearestFrameIndex,
  speedLabel,
  type ReplaySpeed,
} from './replayModel';
import type { FitMode, PoseAnnotation, PoseThemeColors } from './types';

export interface PoseReplayKeyFrame {
  /** ms on the same clock as `t` */
  t: number;
  label: string;
  kind?: string;
  side?: Side;
}

export interface PoseReplayProps {
  /** Nominal sampling rate (used when `t` is missing or inconsistent) */
  fps: number;
  /** Frame times in ms */
  t: readonly number[];
  /** 132 numbers per frame (33 × x, y, z, visibility) or null when no pose was detected */
  landmarks: readonly (readonly number[] | null)[];
  keyFrames?: readonly PoseReplayKeyFrame[];
  video: { width: number; height: number; mirrored?: boolean };
  /** Annotations for a frame (angle arcs, alignment lines, highlights) */
  annotate?: (frameIndex: number) => readonly PoseAnnotation[] | undefined;
  /** Accessible name of the player, e.g. "Skeleton replay of your squat" */
  label: string;
  fit?: FitMode;
  mirrored?: boolean;
  /** Draw a floor guide estimated from the feet (default true) */
  showFloor?: boolean;
  /** Start playing on mount. Ignored when the user prefers reduced motion. */
  autoPlay?: boolean;
  loop?: boolean;
  initialFrame?: number;
  initialSpeed?: ReplaySpeed;
  onFrameChange?: (frameIndex: number) => void;
  theme?: Partial<PoseThemeColors>;
  emptyMessage?: string;
  className?: string;
}

const PAGE_STEP = 10;

export function PoseReplay({
  fps,
  t,
  landmarks,
  keyFrames = [],
  video,
  annotate,
  label,
  fit = 'contain',
  mirrored,
  showFloor = true,
  autoPlay = false,
  loop = false,
  initialFrame = 0,
  initialSpeed = 1,
  onFrameChange,
  theme,
  emptyMessage = 'No replay data',
  className,
}: PoseReplayProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const count = landmarks.length;
  const times = useMemo(() => buildTimeline(t, count, fps), [t, count, fps]);
  const duration = count ? times[count - 1] : 0;
  const floorY = useMemo(() => (showFloor ? estimateFloorY(landmarks) : null), [landmarks, showFloor]);
  const keys = useMemo(
    () =>
      keyFrames
        .filter((k) => Number.isFinite(k.t))
        .map((k, i) => ({ ...k, id: `${i}-${k.t}`, frame: nearestFrameIndex(times, k.t - (t[0] ?? 0)) }))
        .sort((a, b) => a.frame - b.frame),
    [keyFrames, times, t],
  );

  const reducedMotion = usePrefersReducedMotion();
  const [frame, setFrame] = useState(() => clampFrame(initialFrame, count));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(initialSpeed);

  const frameRef = useRef(frame);
  const speedRef = useRef(speed);
  const loopRef = useRef(loop);
  frameRef.current = frame;
  speedRef.current = speed;
  loopRef.current = loop;

  const current = clampFrame(frame, count);
  const data = count ? landmarks[current] : null;
  const hasPose = isPoseFrame(data);
  const canPlay = count > 1 && duration > 0;

  // Autoplay once on mount, only when motion is welcome.
  const autoPlayed = useRef(false);
  useEffect(() => {
    if (autoPlayed.current) return;
    autoPlayed.current = true;
    if (autoPlay && !reducedMotion && canPlay) setPlaying(true);
  }, [autoPlay, reducedMotion, canPlay]);

  useEffect(() => {
    onFrameChange?.(current);
  }, [current, onFrameChange]);

  // Playback loop: advances a clock by real elapsed time × speed and shows the frame at that time.
  useEffect(() => {
    if (!playing || !canPlay || typeof requestAnimationFrame !== 'function') return;
    let cursor = frameRef.current >= count - 1 ? 0 : times[frameRef.current];
    if (frameRef.current >= count - 1) setFrame(0);
    let last = performance.now();
    let raf = requestAnimationFrame(function tick(now: number) {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      cursor += dt * speedRef.current;
      if (cursor >= duration) {
        if (loopRef.current) {
          cursor %= duration;
        } else {
          setFrame(count - 1);
          setPlaying(false);
          return;
        }
      }
      const next = frameIndexAt(times, cursor);
      if (next !== frameRef.current) {
        frameRef.current = next;
        setFrame(next);
      }
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, canPlay, count, times, duration]);

  const seek = (index: number) => {
    setPlaying(false);
    setFrame(clampFrame(index, count));
  };

  const onSliderKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = current + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current - 1;
        break;
      case 'PageUp':
        next = current + PAGE_STEP;
        break;
      case 'PageDown':
        next = current - PAGE_STEP;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      case ' ':
      case 'k':
      case 'K':
        if (canPlay) {
          event.preventDefault();
          setPlaying((p) => !p);
        }
        return;
      default:
        return;
    }
    event.preventDefault();
    seek(next);
  };

  const annotations = useMemo(() => {
    const list: PoseAnnotation[] = [];
    if (floorY !== null) list.push({ kind: 'guide', y: floorY, label: 'Floor' });
    if (hasPose && annotate) {
      const extra = annotate(current);
      if (extra) list.push(...extra);
    }
    return list;
  }, [floorY, hasPose, annotate, current]);

  const timeText = `${formatSeconds(times[current] ?? 0)} / ${formatSeconds(duration)}`;
  const activeKeys = keys.filter((k) => k.frame === current);
  const valueText =
    `${formatSeconds(times[current] ?? 0)} of ${formatSeconds(duration)}, frame ${current + 1} of ${count}` +
    activeKeys.map((k) => `, ${k.label}${k.side ? ` (${k.side} side)` : ''}`).join('') +
    (hasPose ? '' : ', no pose detected');

  if (!count) {
    return (
      <div className={cx('mg-pose-replay is-empty', className)} role="group" aria-label={label}>
        <div className="mg-pose-replay__stage mg-pose-replay__stage--empty">
          <p className="mg-pose-replay__message">{emptyMessage}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={cx('mg-pose-replay', className)} role="group" aria-label={label}>
      <div className="mg-pose-replay__stage">
        <PoseCanvas
          landmarks={hasPose ? data : null}
          video={video}
          fit={fit}
          mirrored={mirrored}
          annotations={annotations}
          theme={theme}
          showFrame
          label={`${label}: ${valueText}`}
        >
          <span className="mg-pose-replay__stamp" aria-hidden="true">
            {String(current + 1).padStart(String(count).length, '0')} / {count}
          </span>
          {activeKeys.length > 0 && (
            <span className="mg-pose-replay__key-tag" aria-hidden="true">
              {activeKeys.map((k, i) => (
                <span key={k.id} className="mg-pose-replay__key-tag-item">
                  {i > 0 && <span className="mg-pose-replay__key-tag-sep">·</span>}
                  {k.label}
                  {k.side && <SideTag side={k.side} />}
                </span>
              ))}
            </span>
          )}
          {!hasPose && (
            <p className="mg-pose-replay__message" data-testid="no-pose">
              No pose detected
            </p>
          )}
        </PoseCanvas>
      </div>

      <div className="mg-pose-replay__controls">
        <div className="mg-pose-replay__transport">
          <button
            type="button"
            className="mg-pose-replay__button mg-pose-replay__button--primary"
            onClick={() => setPlaying((p) => !p)}
            disabled={!canPlay}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
          >
            {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
          </button>
          <button
            type="button"
            className="mg-pose-replay__button"
            onClick={() => seek(current - 1)}
            disabled={current <= 0}
            aria-label="Previous frame"
          >
            <StepBackIcon size={20} />
          </button>
          <button
            type="button"
            className="mg-pose-replay__button"
            onClick={() => seek(current + 1)}
            disabled={current >= count - 1}
            aria-label="Next frame"
          >
            <StepForwardIcon size={20} />
          </button>
        </div>

        <div className="mg-pose-replay__scrub">
          <div className="mg-pose-replay__track">
            <input
              type="range"
              className="mg-pose-replay__slider"
              min={0}
              max={Math.max(0, count - 1)}
              step={1}
              value={current}
              aria-label="Replay position"
              aria-valuetext={valueText}
              aria-describedby={`${uid}-time`}
              style={{ '--mg-pose-progress': `${count > 1 ? (current / (count - 1)) * 100 : 0}%` } as CSSProperties}
              onChange={(event: ChangeEvent<HTMLInputElement>) => seek(Number(event.target.value))}
              onKeyDown={onSliderKeyDown}
            />
            {keys.length > 0 && count > 1 && (
              <span className="mg-pose-replay__ticks" aria-hidden="true">
                {keys.map((k) => (
                  <span
                    key={k.id}
                    className={cx('mg-pose-replay__tick', k.frame === current && 'is-current')}
                    style={{ '--mg-pose-tick': k.frame / (count - 1) } as CSSProperties}
                  />
                ))}
              </span>
            )}
          </div>
          <output className="mg-pose-replay__time" id={`${uid}-time`} aria-live="off">
            {timeText}
          </output>
        </div>

        <div className="mg-pose-replay__speed" role="group" aria-label="Playback speed">
          {REPLAY_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className="mg-pose-replay__chip"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
            >
              {speedLabel(s)}
            </button>
          ))}
        </div>
      </div>

      {keys.length > 0 && (
        <div className="mg-pose-replay__keys" role="group" aria-label="Key frames">
          {keys.map((k) => (
            <button
              key={k.id}
              type="button"
              className="mg-pose-replay__key"
              aria-current={k.frame === current ? 'true' : undefined}
              onClick={() => seek(k.frame)}
            >
              <span className="mg-pose-replay__key-label">
                {k.label}
                {k.side && <SideTag side={k.side} />}
              </span>
              <span className="mg-pose-replay__key-time">{formatSeconds(times[k.frame] ?? 0)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SideTag({ side }: { side: Side }) {
  return (
    <span className={`mg-viz-side-tag mg-viz-side-tag--${side}`}>
      <span aria-hidden="true">{side === 'left' ? 'L' : 'R'}</span>
      <span className="mg-viz-sr">{side === 'left' ? 'left side' : 'right side'}</span>
    </span>
  );
}
