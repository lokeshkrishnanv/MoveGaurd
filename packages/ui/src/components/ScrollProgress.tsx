/**
 * Thin reading-progress bar fixed to the top of the viewport. Decorative by default (hidden from assistive
 * technology); pass `label` to expose it as a labelled progressbar. Measures the whole page or a `target` element.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { cx } from './internal/cx';
import './page.css';

export interface ScrollProgressProps {
  /** Measure progress through this element instead of the whole document. */
  target?: RefObject<HTMLElement | null>;
  /** Expose as role="progressbar" with this name (otherwise aria-hidden). */
  label?: string;
  className?: string;
}

function measure(target: HTMLElement | null | undefined): number {
  const viewport = window.innerHeight;
  if (target) {
    const rect = target.getBoundingClientRect();
    const total = rect.height - viewport;
    if (total <= 0) return rect.top <= 0 ? 1 : 0;
    return Math.min(Math.max(-rect.top / total, 0), 1);
  }
  const doc = document.documentElement;
  const total = doc.scrollHeight - viewport;
  return total > 0 ? Math.min(Math.max(window.scrollY / total, 0), 1) : 0;
}

export function ScrollProgress({ target, label, className }: ScrollProgressProps) {
  const fillRef = useRef<HTMLSpanElement>(null);
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    let frame = 0;
    let lastPercent = -1;
    const update = () => {
      frame = 0;
      const progress = measure(target?.current);
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${progress})`;
      const rounded = Math.round(progress * 100);
      if (label && rounded !== lastPercent) {
        lastPercent = rounded;
        setPercent(rounded);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    observer?.observe(target?.current ?? document.body);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [target, label]);

  const a11y = label
    ? { role: 'progressbar' as const, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent }
    : { 'aria-hidden': true as const };

  return (
    <div className={cx('mg-scroll-progress', className)} {...a11y}>
      <span ref={fillRef} className="mg-scroll-progress__fill" />
    </div>
  );
}
