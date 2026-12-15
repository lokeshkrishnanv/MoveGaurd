import type { ExplainReason } from '../../services/auth';
import { ButtonLink } from '../ButtonLink';
import { PageMessage } from '../PageMessage';

const COPY: Record<ExplainReason, { eyebrow: string; title: string; body: string; action: boolean }> = {
  needs_account: {
    eyebrow: 'Not available on this device',
    title: 'This needs a MoveGuard account',
    body: 'Sharing a passport and clinician access work through the MoveGuard server. This copy of MoveGuard keeps everything on this device, so they are not available here. Assessments, results, routines, progress and your own report all work on your device.',
    action: true,
  },
  clinician_only: {
    eyebrow: 'Clinicians only',
    title: 'For verified clinicians',
    body: 'This area is for clinicians whose registration MoveGuard has checked. Your own results, routine and Risk Passport are in your dashboard.',
    action: true,
  },
  clinician_unverified: {
    eyebrow: 'Verification pending',
    title: 'Your clinician account is waiting for verification',
    body: 'MoveGuard checks each clinician registration by hand before shared passports can be opened. Your athletes will appear here once that is done.',
    action: true,
  },
  unconfigured: {
    eyebrow: 'Setup required',
    title: 'MoveGuard is not set up',
    body: 'This installation is missing its configuration, so no data can be stored.',
    action: false,
  },
};

/** Honest explanation shown instead of a page the person cannot use (never a fake or empty imitation). */
export function GuardExplanation({ reason }: { reason: ExplainReason }) {
  const copy = COPY[reason];
  return (
    <div className="app-guard-state">
      <PageMessage
        eyebrow={copy.eyebrow}
        title={copy.title}
        actions={copy.action ? <ButtonLink to="/dashboard">Go to your dashboard</ButtonLink> : undefined}
      >
        <p>{copy.body}</p>
      </PageMessage>
    </div>
  );
}
