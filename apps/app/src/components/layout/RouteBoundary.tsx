import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Button, CopyButton, ErrorBoundary, ErrorState, useOnlineStatus } from '@moveguard/ui';
import { canWorkOffline } from '../../services/offline';

/** True for a failed lazy-chunk load (a new version was deployed while the tab was open, or the connection is gone). */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Failed to fetch/i.test(message);
}

const MAX_DETAIL_LENGTH = 500;

/**
 * What "Copy error details" copies: the error message only, trimmed and length-limited (never component state,
 * props, stack traces or anything the person entered). Same rule as the default fallback in @moveguard/ui.
 */
export function errorDetailsText(error: Error): string {
  const message = (error.message ?? '').trim() || 'Unknown error';
  return message.length > MAX_DETAIL_LENGTH ? `${message.slice(0, MAX_DETAIL_LENGTH)}…` : message;
}

function reload() {
  window.location.reload();
}

/**
 * Why a page cannot open offline. Where the service worker can store the app (production builds in browsers with
 * service workers), this page was not stored yet: usually the first visit had not finished storing the app, and a
 * reload with a connection stores every page. Elsewhere only the pages already opened work offline.
 */
export const OFFLINE_PAGE_NOT_STORED =
  'This page is not stored on this device yet, so it cannot open without a connection. Pages you have already opened still work, and your saved data is safe. Connect to the internet and reload, and MoveGuard will keep every page on this device for offline use.';
export const OFFLINE_PAGE_NOT_DOWNLOADED =
  'This page has not been downloaded to this device yet, so it cannot open without a connection. Pages you have already opened still work, and your saved data is safe. Connect to the internet, then reload.';

/**
 * A page whose code could not be downloaded. React keeps the failed import, so only a reload can retry it. When the
 * browser is offline the screen says so plainly instead of suggesting an update, and changes once the connection
 * returns.
 */
function ChunkErrorState({ details }: { details: string }) {
  const online = useOnlineStatus();
  const [wasOffline, setWasOffline] = useState(!online);
  useEffect(() => {
    if (!online) setWasOffline(true);
  }, [online]);

  const copy = <CopyButton text={details} label="Copy error details" size="md" />;
  if (!online) {
    return (
      <ErrorState
        className="app-route-error"
        title="You are offline"
        body={<p>{canWorkOffline() ? OFFLINE_PAGE_NOT_STORED : OFFLINE_PAGE_NOT_DOWNLOADED}</p>}
        onRetry={reload}
        retryLabel="Reload the app"
        secondaryAction={copy}
        details={details}
      />
    );
  }
  return (
    <ErrorState
      className="app-route-error"
      title={wasOffline ? 'You are back online' : 'This page needs a refresh'}
      body={
        <p>
          {wasOffline
            ? 'Reload to open this page.'
            : 'MoveGuard could not load this page. It may have been updated, or the connection dropped. Reload to get the latest version.'}
        </p>
      }
      onRetry={reload}
      retryLabel="Reload the app"
      secondaryAction={copy}
      details={details}
    />
  );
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
          <ChunkErrorState details={errorDetailsText(error)} />
        ) : (
          <ErrorState
            className="app-route-error"
            title="This page stopped working"
            body={<p>Your saved data is safe. Try again, or reload the app if it keeps happening.</p>}
            onRetry={reset}
            secondaryAction={
              <>
                <Button variant="secondary" onClick={reload}>
                  Reload the app
                </Button>
                <CopyButton text={errorDetailsText(error)} label="Copy error details" size="md" />
              </>
            }
            details={errorDetailsText(error)}
          />
        )
      }
    >
      {children}
    </ErrorBoundary>
  );
}
