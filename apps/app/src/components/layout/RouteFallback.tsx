import { useEffect, useState } from 'react';
import { LoadingScreen } from '@moveguard/ui';

export interface RouteFallbackProps {
  label?: string;
  fullscreen?: boolean;
}

/**
 * Calm loading state for lazy routes and guards. Waits a moment before appearing so fast loads do not flash a
 * spinner; there is no fake progress.
 */
export function RouteFallback({ label = 'Loading', fullscreen = false }: RouteFallbackProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 250);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return <div className="app-fallback" aria-busy="true" />;
  return <LoadingScreen status={label} fullscreen={fullscreen} className="app-fallback" />;
}
