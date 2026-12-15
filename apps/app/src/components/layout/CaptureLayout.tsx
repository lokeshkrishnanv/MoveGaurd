import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { RouteBoundary } from './RouteBoundary';
import { RouteFallback } from './RouteFallback';
import { useRouteEffects } from './useRouteEffects';

/** Capture layout: nothing but the page (the capture screen controls the full viewport). */
export default function CaptureLayout() {
  useRouteEffects();
  return (
    <main id="main" tabIndex={-1} className="app-capture">
      <RouteBoundary>
        <Suspense fallback={<RouteFallback label="Preparing the camera screen" fullscreen />}>
          <Outlet />
        </Suspense>
      </RouteBoundary>
    </main>
  );
}
