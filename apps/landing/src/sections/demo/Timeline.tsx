/**
 * Movement timeline: on-screen knee-in angle per side over the replay, with phase markers from the analysis
 * (initial contact, peak knee-in, settled, squat bottoms) and a playhead synced to the replay.
 * The chart is a visual aid; its text alternative summarises the phases.
 */
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { ReplayData } from '@moveguard/core';
import type { DemoSeries } from './demoModel';

/** Drawn 1:1 in CSS pixels (the width is measured), so labels keep their normal font size at any width. */
const DEFAULT_W = 640;
const H = 170;
const PAD = { l: 40, r: 12, t: 14, b: 24 };

export interface TimelineProps {
  replay: ReplayData;
  series: DemoSeries;
  frame: number;
}

function path(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  return d.trim();
}

const KIND_CLASS: Record<string, string> = {
  initial_contact: 'contact',
  peak_knee_in: 'peak',
  stabilized: 'settled',
  peak_flexion: 'flexion',
  bottom: 'bottom',
  foot_strike: 'contact',
};

const StaticChart = memo(function StaticChart({ replay, series, W }: Omit<TimelineProps, 'frame'> & { W: number }) {
  const n = series.t.length;
  const t0 = series.t[0] ?? 0;
  const t1 = series.t[n - 1] ?? 1;
  const all = [...series.kneeInLeft, ...series.kneeInRight].filter((v): v is number => v !== null);
  const max = Math.max(10, Math.ceil((Math.max(...all, 0) + 2) / 5) * 5);
  const min = Math.min(-5, Math.floor((Math.min(...all, 0) - 2) / 5) * 5);
  const xt = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
  const x = (i: number) => xt(series.t[i] ?? t0);
  const y = (v: number) => PAD.t + ((max - v) / (max - min)) * (H - PAD.t - PAD.b);
  const ticks = [min, 0, max].filter((v, i, a) => a.indexOf(v) === i);
  const seconds = Math.floor((t1 - t0) / 1000);
  return (
    <g>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'lp-tl__zero' : 'lp-tl__grid'} />
          <text x={PAD.l - 6} y={y(v) + 4} className="lp-tl__axis" textAnchor="end">
            {v}°
          </text>
        </g>
      ))}
      {Array.from({ length: seconds + 1 }, (_, s) => (
        <text key={s} x={xt(t0 + s * 1000)} y={H - 6} className="lp-tl__axis" textAnchor="middle">
          {s}s
        </text>
      ))}
      {replay.keyFrames.map((k, i) => (
        <line key={`${k.t}-${i}`} x1={xt(k.t)} x2={xt(k.t)} y1={PAD.t} y2={H - PAD.b} className={`lp-tl__marker lp-tl__marker--${KIND_CLASS[k.kind] ?? 'other'}`} />
      ))}
      <path d={path(series.kneeInLeft, x, y)} className="lp-tl__line lp-tl__line--left" />
      <path d={path(series.kneeInRight, x, y)} className="lp-tl__line lp-tl__line--right" />
    </g>
  );
});

export function Timeline({ replay, series, frame }: TimelineProps) {
  const figRef = useRef<HTMLElement>(null);
  const [W, setW] = useState(DEFAULT_W);
  useLayoutEffect(() => {
    const el = figRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setW((prev) => (Math.abs(prev - w) > 1 ? w : prev));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = series.t.length;
  const t0 = series.t[0] ?? 0;
  const t1 = series.t[n - 1] ?? 1;
  const xt = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
  const px = xt(series.t[Math.min(Math.max(frame, 0), n - 1)] ?? t0);
  const kinds = new Set(replay.keyFrames.map((k) => KIND_CLASS[k.kind] ?? 'other'));
  return (
    <figure className="lp-tl" ref={figRef}>
      <figcaption className="lp-tl__head">
        <span className="lp-tl__title">Movement timeline: knee-in angle</span>
        <span className="lp-tl__legend" aria-hidden="true">
          <span className="lp-tl__key lp-tl__key--left">L knee</span>
          <span className="lp-tl__key lp-tl__key--right">R knee</span>
          {kinds.has('contact') && <span className="lp-tl__key lp-tl__key--contact">Initial contact</span>}
          {kinds.has('peak') && <span className="lp-tl__key lp-tl__key--peak">Peak knee-in</span>}
          {kinds.has('settled') && <span className="lp-tl__key lp-tl__key--settled">Settled</span>}
          {kinds.has('bottom') && <span className="lp-tl__key lp-tl__key--bottom">Bottom of rep</span>}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="lp-tl__svg" role="img" aria-label={`Knee-in angle over time for both knees with ${replay.keyFrames.length} phase markers: ${replay.keyFrames.map((k) => k.label).join('; ')}.`}>
        <StaticChart replay={replay} series={series} W={W} />
        <line x1={px} x2={px} y1={PAD.t - 6} y2={H - PAD.b} className="lp-tl__playhead" />
      </svg>
    </figure>
  );
}
