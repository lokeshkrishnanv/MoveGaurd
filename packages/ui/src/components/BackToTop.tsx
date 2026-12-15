/**
 * Back to top: appears after the reader has scrolled about one viewport, scrolls smoothly (instantly under reduced
 * motion) and moves keyboard focus to the top of the page (or to `focusTargetId`) so Tab continues from there.
 */
import { useEffect, useState } from 'react';
import { ChevronUpIcon } from '../icons/icons';
import { cx } from './internal/cx';
import { scrollBehavior } from './internal/env';
import { focusElement, focusTarget } from './internal/focus';
import './page.css';

export interface BackToTopProps {
  label?: string;
  /** Show after this many px of scroll (default: one viewport height). */
  threshold?: number;
  /** Element to focus after scrolling (e.g. the skip-link target); default: the top of the document. */
  focusTargetId?: string;
  /** CSS selector of full-screen (pinned) sections: the button hides while one of them is behind it. */
  hideOver?: string;
  className?: string;
}

export function BackToTop({ label = 'Back to top', threshold, focusTargetId, hideOver, className }: BackToTopProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const limit = threshold ?? window.innerHeight;
      const vh = window.innerHeight;
      // Hidden while a pinned section spans the bottom of the viewport, where the button sits.
      const covered = hideOver
        ? Array.from(document.querySelectorAll(hideOver)).some((el) => {
            const r = el.getBoundingClientRect();
            return r.top < vh - 72 && r.bottom > vh - 16;
          })
        : false;
      setVisible(window.scrollY > limit && !covered);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [threshold, hideOver]);

  const goTop = () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
    const target = focusTargetId ? document.getElementById(focusTargetId) : null;
    if (target) {
      focusTarget(target, true);
      return;
    }
    // Focus the document start so the next Tab begins at the top (skip link first).
    const body = document.body;
    const hadTabIndex = body.hasAttribute('tabindex');
    if (!hadTabIndex) body.setAttribute('tabindex', '-1');
    focusElement(body, true);
    if (!hadTabIndex) body.addEventListener('blur', () => body.removeAttribute('tabindex'), { once: true });
  };

  return (
    <button
      type="button"
      className={cx('mg-back-to-top', visible && 'mg-back-to-top--visible', className)}
      onClick={goTop}
      tabIndex={visible ? 0 : -1}
      aria-hidden={visible ? undefined : true}
    >
      <ChevronUpIcon size={18} />
      <span className="mg-back-to-top__label">{label}</span>
    </button>
  );
}
