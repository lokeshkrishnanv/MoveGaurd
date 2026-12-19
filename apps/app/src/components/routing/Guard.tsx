import { useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState } from '@moveguard/ui';
import { safeReturnPath, useAuth, type GuardDecision, type GuardState } from '../../services/auth';
import { RouteFallback } from '../layout/RouteFallback';
import { GuardExplanation } from './GuardExplanation';

export type Decide = (state: GuardState) => GuardDecision;

/** Current guard input from the auth context. */
export function useGuardState(): GuardState {
  const auth = useAuth();
  return { mode: auth.mode, status: auth.status, user: auth.user, me: auth.me, meError: auth.meError ?? null };
}

function ProfileError() {
  const auth = useAuth();
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await auth.refreshMe();
    } catch {
      // The context keeps the error message; the button becomes available again.
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div className="app-guard-state">
      <ErrorState
        title="We could not load your profile"
        body={<p>{auth.meError ?? 'Check your connection and try again.'}</p>}
        onRetry={() => void retry()}
        retrying={retrying}
      />
    </div>
  );
}

/** Renders a guard decision: the page (children or nested routes), a redirect, a loading state or an explanation. */
export function Guard({ decide, children }: { decide: Decide; children?: ReactNode }) {
  const state = useGuardState();
  const location = useLocation();
  const decision = decide(state);
  switch (decision.kind) {
    case 'allow':
      return children ?? <Outlet />;
    case 'loading':
      return <RouteFallback fullscreen />;
    case 'redirect':
      return (
        <Navigate
          to={(decision.resumeFrom && safeReturnPath((location.state as { from?: unknown } | null)?.from)) || decision.to}
          replace
          // Only the path and query are remembered: the fragment can hold a share token, which must never be written
          // into history.state (browsers keep it for back/forward and session restore).
          state={decision.keepFrom ? { from: { pathname: location.pathname, search: location.search } } : undefined}
        />
      );
    case 'error':
      return <ProfileError />;
    case 'explain':
      return <GuardExplanation reason={decision.reason} />;
  }
}
