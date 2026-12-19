/**
 * React wrapper around drawPose: DPR-aware canvas that follows its container size and reads theme colours from
 * CSS custom properties at draw time (refreshed when <html data-theme> changes).
 *
 * Two ways to feed it:
 *  - declarative: pass `landmarks` (redraws on every render);
 *  - imperative (live camera, no React re-render per frame): leave `landmarks` undefined and call
 *    `ref.current.draw(landmarks, annotations)`; resizes and theme changes repaint the last drawn pose.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { cx } from '../charts/internal/cx';
import { useElementSize } from '../charts/internal/hooks';
import { drawPose } from './drawPose';
import { computeFit, type FitTransform } from './geometry';
import './pose.css';
import { resolveThemeColors } from './themeColors';
import type { FitMode, LandmarkInput, PoseAnnotation, PoseThemeColors } from './types';

export interface PoseCanvasHandle {
  /** Draws immediately without a React render (e.g. once per camera frame). */
  draw(landmarks: LandmarkInput | null, annotations?: readonly PoseAnnotation[]): void;
  /** Re-reads the theme colours and repaints. */
  refreshTheme(): void;
  readonly canvas: HTMLCanvasElement | null;
}

export interface PoseCanvasProps {
  landmarks?: LandmarkInput | null;
  /** Camera frame geometry the landmarks refer to */
  video: { width: number; height: number; mirrored?: boolean };
  fit?: FitMode;
  /** Overrides `video.mirrored` */
  mirrored?: boolean;
  annotations?: readonly PoseAnnotation[];
  highlight?: readonly number[];
  visibilityThreshold?: number;
  sideColoring?: boolean;
  detail?: boolean;
  /** Explicit colours; anything omitted is read from CSS custom properties */
  theme?: Partial<PoseThemeColors>;
  /** Registration marks at the corners of the camera frame (useful without a video behind the skeleton) */
  showFrame?: boolean;
  /**
   * Drawn under the skeleton, in canvas pixels, with the same fit as the pose (e.g. a floor line in a demonstration).
   * Source pixel (x, y) maps to (fit.offsetX + x · fit.scale, fit.offsetY + y · fit.scale).
   */
  underlay?: (ctx: CanvasRenderingContext2D, fit: FitTransform, colors: PoseThemeColors) => void;
  /** 'aspect' (default): takes the video's aspect ratio. 'fill': covers a positioned parent, e.g. over a <video>. */
  layout?: 'aspect' | 'fill';
  /** Accessible name of the canvas image */
  label: string;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<PoseCanvasHandle>;
  /** Overlay content (status text, badges) positioned over the canvas */
  children?: ReactNode;
}

interface LiveFrame {
  landmarks: LandmarkInput | null;
  annotations?: readonly PoseAnnotation[];
}

export function PoseCanvas(props: PoseCanvasProps) {
  const { video, layout = 'aspect', label, className, style, ref, children, theme } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [wrapRef, size] = useElementSize<HTMLDivElement>(0, 0);
  const colorsRef = useRef<PoseThemeColors | null>(null);
  const liveRef = useRef<LiveFrame | null>(null);
  const propsRef = useRef(props);
  const sizeRef = useRef(size);
  propsRef.current = props;
  sizeRef.current = size;

  const paint = useCallback((frame?: LiveFrame) => {
    const canvas = canvasRef.current;
    const { width, height, measured } = sizeRef.current;
    if (!canvas || !measured || !(width > 0) || !(height > 0)) return;
    const p = propsRef.current;
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!colorsRef.current) colorsRef.current = resolveThemeColors(canvas, p.theme);
    const colors = colorsRef.current;
    const rect = { x: 0, y: 0, width, height };
    const source = { width: p.video.width, height: p.video.height };
    const fit = p.fit ?? 'contain';
    if (p.showFrame) drawFrameMarks(ctx, computeFit(source, rect, fit), colors.muted);
    if (p.underlay) {
      ctx.save();
      p.underlay(ctx, computeFit(source, rect, fit), colors);
      ctx.restore();
    }
    const data: LiveFrame =
      frame ?? (p.landmarks !== undefined ? { landmarks: p.landmarks, annotations: p.annotations } : liveRef.current ?? { landmarks: null });
    drawPose(ctx, data.landmarks, {
      rect,
      source,
      fit,
      mirrored: p.mirrored ?? p.video.mirrored ?? false,
      colors,
      annotations: data.annotations ?? p.annotations,
      highlight: p.highlight,
      visibilityThreshold: p.visibilityThreshold,
      sideColoring: p.sideColoring,
      detail: p.detail,
    });
  }, []);

  const themeKey = theme ? JSON.stringify(theme) : '';
  useLayoutEffect(() => {
    colorsRef.current = null;
  }, [themeKey]);

  // Repaint after every render (prop or size change). Drawing costs well under a millisecond.
  useLayoutEffect(() => {
    paint();
  });

  // Theme switches change [data-theme] (or classes) on <html>: refresh colours and repaint.
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    const observer = new MutationObserver(() => {
      colorsRef.current = null;
      paint();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => observer.disconnect();
  }, [paint]);

  // Moving the window to a screen with another pixel ratio needs a sharper (or smaller) backing store.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const onChange = () => paint();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [paint, size.width, size.height]);

  useImperativeHandle(
    ref,
    () => ({
      draw(landmarks, annotations) {
        liveRef.current = { landmarks, annotations };
        paint(liveRef.current);
      },
      refreshTheme() {
        colorsRef.current = null;
        paint();
      },
      get canvas() {
        return canvasRef.current;
      },
    }),
    [paint],
  );

  const ratio = video.width > 0 && video.height > 0 ? `${video.width} / ${video.height}` : '4 / 3';
  return (
    <div
      ref={wrapRef}
      className={cx('mg-pose-canvas', layout === 'fill' && 'mg-pose-canvas--fill', className)}
      style={layout === 'aspect' ? { aspectRatio: ratio, ...style } : style}
    >
      <canvas ref={canvasRef} className="mg-pose-canvas__canvas" role="img" aria-label={label} />
      {children}
    </div>
  );
}

/** Corner registration marks around the fitted camera frame. */
function drawFrameMarks(ctx: CanvasRenderingContext2D, fit: FitTransform, color: string): void {
  const { offsetX: x, offsetY: y, width: w, height: h } = fit;
  const m = Math.max(6, Math.min(16, w / 10, h / 10));
  const x0 = x + 0.5;
  const y0 = y + 0.5;
  const x1 = x + w - 0.5;
  const y1 = y + h - 0.5;
  ctx.save();
  ctx.globalAlpha = 0.65;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x0, y0 + m);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + m, y0);
  ctx.moveTo(x1 - m, y0);
  ctx.lineTo(x1, y0);
  ctx.lineTo(x1, y0 + m);
  ctx.moveTo(x1, y1 - m);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - m, y1);
  ctx.moveTo(x0 + m, y1);
  ctx.lineTo(x0, y1);
  ctx.lineTo(x0, y1 - m);
  ctx.stroke();
  ctx.restore();
}
