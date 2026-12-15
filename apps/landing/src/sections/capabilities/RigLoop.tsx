/**
 * Looping skeleton illustration for the lead capability: a simulated squat from the synthetic rig, drawn with
 * PoseCanvas. Plays only while visible; under reduced motion it shows one still frame.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { packLandmarks, synthesizeSession } from '@moveguard/core';
import { applyFraming, displayFraming } from '../demo/demoModel';
import { PoseCanvas, useReducedMotion, type PoseAnnotation, type PoseCanvasHandle } from '@moveguard/ui';

const ANNOTATIONS: readonly PoseAnnotation[] = [
  { kind: 'angle', vertex: 25, from: 23, to: 27, tone: 'left' },
  { kind: 'angle', vertex: 26, from: 24, to: 28, tone: 'right' },
];

export function RigLoop() {
  const handle = useRef<PoseCanvasHandle>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const session = useMemo(
    () => synthesizeSession({ type: 'squat', reps: 2, seed: 7301, noise: 0, jitterMs: 0, leadInSec: 0.5, leadOutSec: 0.5 }),
    [],
  );
  // Re-frame (uniform zoom) so the figure fills the illustration box; times stay as recorded.
  const frames = useMemo(() => {
    const flat = session.frames.map((f) => (f.landmarks ? packLandmarks(f.landmarks) : null));
    const framing = displayFraming(flat, session.video, 4 / 3);
    return session.frames.map((f, i) => ({ t: f.t, landmarks: flat[i] ? applyFraming(flat[i]!, framing) : null }));
  }, [session]);
  const still = frames[Math.floor(frames.length * 0.3)]?.landmarks ?? null;

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !visible || frames.length === 0) return;
    const duration = frames[frames.length - 1]!.t;
    let raf = 0;
    let start = 0;
    let lastIndex = -1;
    const tick = (now: number) => {
      if (!start) start = now;
      const t = (now - start) % duration;
      let i = lastIndex >= 0 && frames[lastIndex]!.t <= t ? lastIndex : 0;
      while (i + 1 < frames.length && frames[i + 1]!.t <= t) i++;
      if (i !== lastIndex) {
        lastIndex = i;
        handle.current?.draw(frames[i]!.landmarks, ANNOTATIONS);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, visible, frames]);

  return (
    <div ref={wrap} className="lp-rigloop">
      <PoseCanvas
        ref={handle}
        landmarks={still}
        annotations={ANNOTATIONS}
        video={session.video}
        fit="cover"
        layout="fill"
        label="Illustration: a simulated person squatting, drawn as a skeleton of 33 tracked points with knee angles"
      />
      <span className="lp-rigloop__tag">Illustration · simulated skeleton</span>
    </div>
  );
}
