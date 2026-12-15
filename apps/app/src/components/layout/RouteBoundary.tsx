import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Button, ErrorBoundary, ErrorState } from '@moveguard/ui';

/** True for a failed lazy-chunk load (usually a new version was deployed while the tab was open). */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Failed to fetch/i.test(message);
}

function reload() {
  window.location.reload();
}

/**
 * Route-level error boundary: a failing page never takes the navigation down with it. It resets when the person
 * navigates elsewhere. A failed chunk load cannot be retried in place (React caches it), so it offers a reload.
 */
export function RouteBoundary({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary
      resetKeys={[pathname]}
      fallback={({ error, reset }) =>
        isChunkLoadError(error) ? (
          <ErrorState
            className="app-route-error"
            title="This page needs a refresh"
            body={<p>MoveGuard could not load this page. It may have been updated. Reload to get the latest version.</p>}
            onRetry={reload}
            retryLabel="Reload the app"
          />
        ) : (
          <ErrorState
            className="app-route-error"
            title="This page stopped working"
            body={<p>Your saved data is safe. Try again, or reload the app if it keeps happening.</p>}
            onRetry={reset}
            secondaryAction={
              <Button variant="secondary" onClick={reload}>
                Reload the app
              </Button>
            }
          />
        )
      }
    >
      {children}
    </ErrorBoundary>
  );
}
