/**
 * Animated demonstration figure: `exerciseDemoFrame` (rig → image landmarks, 1280×720) drawn on PoseCanvas.
 * Plays on its own unless the device asks for reduced motion; then a mid-movement frame is shown and the
 * person can press Play. `restartKey` changes restart the demonstration from the beginning (e.g. "repeat").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exerciseDemoFloorY, exerciseDemoFrame, type Exercise } from '@moveguard/core';
import {
  Button,
  PauseIcon,
  PlayIcon,
  PoseCanvas,
  ReplayIcon,
  prefersReducedMotion,
  useReducedMotion,
  type FitTransform,
  type PoseCanvasHandle,
  type PoseThemeColors,
} from '@moveguard/ui';
import { viewLabel } from './labels';

const SOURCE = { width: 1280, height: 720 };

export interface ExerciseDemoProps {
  exercise: Exercise;
  restartKey?: number;
  /** Hide the Restart button when the page offers its own (the routine player's "Repeat demo"). */
  showRestart?: boolean;
  className?: string;
}

export function ExerciseDemo({ exercise, restartKey = 0, showRestart = true, className }: ExerciseDemoProps) {
  const reduced = useReducedMotion();
  const canvas = useRef<PoseCanvasHandle>(null);
  const time = useRef(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const demo = exercise.demo;
  // Floor line under the figure, so a figure on a box or step is visibly above the floor (drawn under the skeleton).
  const floorY = useMemo(() => exerciseDemoFloorY(demo), [demo]);
  const drawFloor = useCallback(
    (ctx: CanvasRenderingContext2D, fit: FitTransform, colors: PoseThemeColors) => {
      const y = Math.round(fit.offsetY + floorY * SOURCE.height * fit.scale) + 0.5;
      const inset = fit.width * 0.08;
      ctx.strokeStyle = colors.muted;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(fit.offsetX + inset, y);
      ctx.lineTo(fit.offsetX + fit.width - inset, y);
      ctx.stroke();
    },
    [floorY],
  );

  // New exercise: start from the beginning (or a representative still frame under reduced motion).
  useEffect(() => {
    const still = prefersReducedMotion();
    time.current = still ? demo.durationSec * 0.5 : 0;
    setPlaying(!still);
  }, [exercise.id, demo.durationSec]);

  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);

  useEffect(() => {
    if (restartKey > 0) {
      time.current = 0;
      setPlaying(true);
    }
  }, [restartKey]);

  useEffect(() => {
    const draw = () => canvas.current?.draw(exerciseDemoFrame(demo, time.current).landmarks);
    if (!playing) {
      draw();
      return;
    }
    let raf = 0;
    let last: number | null = null;
    const loop = (ts: number) => {
      if (last !== null) time.current += Math.min(0.1, (ts - last) / 1000);
      last = ts;
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, demo]);

  return (
    <figure className={['ex-demo', className].filter(Boolean).join(' ')}>
      <div className="ex-demo__stage">
        <PoseCanvas
          ref={canvas}
          video={SOURCE}
          fit="contain"
          showFrame
          underlay={drawFloor}
          label={`Animated demonstration of ${exercise.name}, ${viewLabel(demo.view).toLowerCase()}`}
        />
      </div>
      <figcaption className="ex-demo__bar">
        <span className="mg-eyebrow">{viewLabel(demo.view)}</span>
        <span className="ex-demo__controls">
          {showRestart && (
            <Button
              variant="ghost"
              size="sm"
              iconStart={<ReplayIcon />}
              onClick={() => {
                time.current = 0;
                setPlaying(true);
              }}
            >
              Restart
            </Button>
          )}
          <Button variant="secondary" size="sm" iconStart={playing ? <PauseIcon /> : <PlayIcon />} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause demo' : 'Play demo'}
          </Button>
        </span>
      </figcaption>
      {reduced && !playing && <p className="ex-demo__note mg-body-s mg-muted">Paused because your device asks for reduced motion. Press Play to watch it move.</p>}
    </figure>
  );
}
