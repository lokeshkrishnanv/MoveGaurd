import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CaptureController, type CaptureOptions, type CaptureSnapshot } from './controller';

/** One controller per mounted capture screen (StrictMode-safe: mount/unmount are idempotent and re-entrant). */
export function useCaptureController(options: CaptureOptions): { controller: CaptureController; snapshot: CaptureSnapshot } {
  const onDoneRef = useRef(options.onDone);
  onDoneRef.current = options.onDone;
  const [controller] = useState(() => new CaptureController({ ...options, onDone: (id) => onDoneRef.current(id) }));
  useEffect(() => {
    controller.mount();
    return () => controller.unmount();
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { controller, snapshot };
}
