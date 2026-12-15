import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { CLAIM_FAILURE_TEXT, classifyClaimError, takeShareTokenFromUrl, type ClaimFailure } from './claimToken';

type ClaimState = { kind: 'claiming' } | { kind: 'failed'; failure: ClaimFailure };

const RETRIABLE: ReadonlySet<ClaimFailure> = new Set(['offline', 'unknown', 'rate_limited']);

/**
 * Opens a shared Risk Passport link. Signed-out visitors are sent to sign in by the route guard and come back
 * here with the link intact. The token is removed from the URL on first render and held only in state.
 */
export default function ClaimSharedPage() {
  const auth = useAuth();
  const repo = useRepository();
  const navigate = useNavigate();
  // Read once: the initializer takes the token and clears it from the address bar.
  const [token] = useState(() => takeShareTokenFromUrl());
  const verified = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const [state, setState] = useState<ClaimState>({ kind: 'claiming' });
  const started = useRef(false);

  const claim = useCallback(async () => {
    if (!token) return;
    setState({ kind: 'claiming' });
    try {
      const { grantId } = await repo.claimShared(token);
      navigate(`/clinician/athletes/${encodeURIComponent(grantId)}`, { replace: true });
    } catch (err) {
      setState({ kind: 'failed', failure: classifyClaimError(err) });
    }
  }, [navigate, repo, token]);

  useEffect(() => {
    if (!token || !verified || started.current) return;
    started.current = true;
    void claim();
  }, [token, verified, claim]);

  if (!token) {
    return (
      <PageMessage eyebrow="Shared passport" title="No share link found" actions={<ButtonLink to="/dashboard">Go to dashboard</ButtonLink>}>
        <p>Open the complete link you received. It ends with a long code after the # sign.</p>
      </PageMessage>
    );
  }

  if (!verified) {
    return (
      <PageMessage eyebrow="Shared passport" title="Clinician access needs verification" actions={<ButtonLink to="/dashboard">Go to dashboard</ButtonLink>}>
        <p>
          Shared passports can only be opened by clinicians whose credentials MoveGuard has checked manually. Your account is not verified
          as a clinician, so no data from this link is shown.
        </p>
      </PageMessage>
    );
  }

  if (state.kind === 'claiming') {
    return (
      <PageMessage eyebrow="Shared passport" title="Opening the shared passport">
        <p role="status">Checking the link. This takes a moment.</p>
      </PageMessage>
    );
  }

  const text = CLAIM_FAILURE_TEXT[state.failure];
  return (
    <PageMessage
      eyebrow="Shared passport"
      title={text.title}
      actions={
        <>
          {RETRIABLE.has(state.failure) && <Button onClick={() => void claim()}>Try again</Button>}
          <ButtonLink to="/clinician" variant={RETRIABLE.has(state.failure) ? 'secondary' : 'primary'}>
            Your shared athletes
          </ButtonLink>
        </>
      }
    >
      <p>{text.body}</p>
    </PageMessage>
  );
}
