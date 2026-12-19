/**
 * Route /assess/:type/capture (owned by app-capture). Reads `painReported` from navigation state (default false)
 * and `?resume=<clientSessionId>`; a session that is already processing or completed routes onwards instead of
 * being recorded twice.
 */
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { ASSESSMENT_TYPES, type AssessmentType, type SessionCheckpoint } from '@moveguard/core';
import { LoadingScreen } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { getSessionStore } from '../../services/session';
import { recoveryState } from '../../services/session/rules';
import { CaptureScreen } from './capture/CaptureScreen';
import { BLOCKED_COPY } from './capture/copy';
import type { SessionBlockReason } from './capture/machine';

type ResumeCheck =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'ok'; checkpoint: SessionCheckpoint }
  | { status: 'redirect'; to: string }
  | { status: 'blocked'; reason: SessionBlockReason };

function isAssessmentType(v: string | undefined): v is AssessmentType {
  return !!v && (ASSESSMENT_TYPES as readonly string[]).includes(v);
}

export default function CapturePage() {
  const { type } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const resumeId = params.get('resume');
  const painReported = (location.state as { painReported?: unknown } | null)?.painReported === true;
  const [check, setCheck] = useState<ResumeCheck>(resumeId ? { status: 'loading' } : { status: 'none' });

  useEffect(() => {
    if (!resumeId || !isAssessmentType(type)) return;
    let cancelled = false;
    setCheck({ status: 'loading' });
    getSessionStore()
      .get(resumeId)
      .then((cp): ResumeCheck => {
        if (!cp) return { status: 'blocked', reason: 'missing' };
        const r = recoveryState(cp);
        if (r === 'processing') return { status: 'redirect', to: `/assess/session/${encodeURIComponent(cp.clientSessionId)}/processing` };
        if (r === 'completed') {
          return cp.assessmentId
            ? { status: 'redirect', to: `/results/${encodeURIComponent(cp.assessmentId)}` }
            : { status: 'redirect', to: `/assess/session/${encodeURIComponent(cp.clientSessionId)}/processing` };
        }
        if (r !== 'resumable') return { status: 'blocked', reason: r };
        if (cp.type !== type) return { status: 'blocked', reason: 'wrong_type' };
        return { status: 'ok', checkpoint: cp };
      })
      .catch((): ResumeCheck => ({ status: 'blocked', reason: 'unavailable' }))
      .then((result) => {
        if (!cancelled) setCheck(result);
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId, type]);

  if (!isAssessmentType(type)) {
    return (
      <div className="cap-page">
        <PageMessage
          eyebrow="Assessment"
          title="We don't know this assessment"
          actions={<ButtonLink to="/assess">See all assessments</ButtonLink>}
        >
          <p>Choose one of the available assessments to set up the camera.</p>
        </PageMessage>
      </div>
    );
  }

  if (check.status === 'loading') return <LoadingScreen status="Opening your saved session" />;
  if (check.status === 'redirect') return <Navigate to={check.to} replace />;
  if (check.status === 'blocked') {
    const copy = BLOCKED_COPY[check.reason] ?? BLOCKED_COPY.missing;
    return (
      <div className="cap-page">
        <PageMessage
          eyebrow="Unfinished session"
          title={copy.title}
          actions={
            <>
              <ButtonLink to={`/assess/${type}`}>Start a fresh assessment</ButtonLink>
              <ButtonLink to="/assess/recover" variant="ghost">
                Unfinished sessions
              </ButtonLink>
            </>
          }
        >
          <p>{copy.body}</p>
        </PageMessage>
      </div>
    );
  }

  return (
    <CaptureScreen
      key={check.status === 'ok' ? check.checkpoint.clientSessionId : 'new'}
      type={type}
      painReported={painReported}
      resume={check.status === 'ok' ? check.checkpoint : undefined}
    />
  );
}
