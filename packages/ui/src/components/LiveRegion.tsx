import { useEffect, useRef, useState } from 'react';
import './a11y.css';

export interface LiveRegionProps {
  /** Text to announce. Changing it announces the new text; set `announceKey` to repeat the same text. */
  message: string;
  /** 'polite' (default) waits for the screen reader to finish; 'assertive' interrupts (use for urgent errors only). */
  politeness?: 'polite' | 'assertive';
  /** Change this value to announce an identical message again (e.g. a counter). */
  announceKey?: string | number;
  /** Keep the message visible instead of visually hidden. */
  visible?: boolean;
  className?: string;
  id?: string;
}

/**
 * A persistent live region. The element is rendered empty first and the message is inserted shortly after, which
 * is what screen readers need to announce it reliably.
 */
export function LiveRegion({ message, politeness = 'polite', announceKey, visible = false, className, id }: LiveRegionProps) {
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setText('');
    if (!message) return;
    timer.current = setTimeout(() => setText(message), 60);
    return () => clearTimeout(timer.current);
  }, [message, announceKey]);

  return (
    <div
      id={id}
      role={politeness === 'assertive' ? 'alert' : 'status'}
      aria-live={politeness}
      aria-atomic="true"
      className={visible ? className : ['mg-visually-hidden', className].filter(Boolean).join(' ')}
    >
      {text}
    </div>
  );
}
