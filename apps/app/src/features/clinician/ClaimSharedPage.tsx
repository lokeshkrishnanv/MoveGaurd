import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { CLAIM_FAILURE_TEXT, classifyClaimError, linkCodeEnding, takeShareToken, type ClaimFailure } from './claimToken';

type ClaimState = { kind: 'confirm' } | { kind: 'claiming' } | { kind: 'failed'; failure: ClaimFailure };

const RETRIABLE: ReadonlySet<ClaimFailure> = new Set(['offline', 'unknown', 'rate_limited']);

/**
 * Opens a shared Risk Passport link. Signed-out visitors are sent to sign in by the route guard and come back here;
 * the token waits in memory meanwhile (claimToken.ts). Claiming is permanent (one clinician per link), so it happens
 * only after the clinician has seen which account it goes to and pressed "Open the passport", never on page load.
 */
export default function ClaimSharedPage() {
  const auth = useAuth();
  const repo = useRepository();
  const navigate = useNavigate();
  // Taken once from memory (or the address bar), then held only in this page's state.
  const [token] = useState(() => takeShareToken());
  const verified = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const [state, setState] = useState<ClaimState>({ kind: 'confirm' });

  const claim = async () => {
    if (!token || state.kind === 'claiming') return;
    setState({ kind: 'claiming' });
    try {
      const { grantId } = await repo.claimShared(token);
      navigate(`/clinician/athletes/${encodeURIComponent(grantId)}`, { replace: true });
    } catch (err) {
      setState({ kind: 'failed', failure: classifyClaimError(err) });
    }
  };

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

  if (state.kind === 'confirm') {
    return (
      <PageMessage
        eyebrow="Shared passport"
        title="Open this shared Risk Passport?"
        actions={
          <>
            <Button onClick={() => void claim()}>Open the passport</Button>
            <ButtonLink to="/clinician" variant="secondary">
              Decline
            </ButtonLink>
          </>
        }
      >
        <p>
          Someone shared their MoveGuard Risk Passport with you. Opening it adds it to your shared athletes. A link can be
          opened by one clinician only, so nobody else can use it afterwards.
        </p>
        <p>
          Open it only if you were expecting it from someone you know. If you decline, nothing is shared with you and the
          link stays unused.
        </p>
        <dl className="app-facts">
          <div>
            <dt>Opens in your account</dt>
            <dd>{auth.user?.email ?? auth.me?.email ?? 'Your MoveGuard account'}</dd>
          </div>
          <div>
            <dt>Link ends with</dt>
            <dd>
              <code className="mg-data">{linkCodeEnding(token)}</code>
              <span className="app-facts__more">Check that it matches the end of the link you received.</span>
            </dd>
          </div>
        </dl>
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
