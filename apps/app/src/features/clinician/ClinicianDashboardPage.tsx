import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ClinicianAthlete } from '@moveguard/core';
import { EmptyState, ErrorState, RiskBadge } from '@moveguard/ui';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { useRepository } from '../../services/data';
import { userMessage } from '../../services/data/userMessage';
import { formatDate, typeLabel } from '../dashboard/records';
import '../dashboard/records.css';
import './clinician.css';

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; athletes: ClinicianAthlete[] };

const STATUS_TEXT: Record<ClinicianAthlete['status'], string> = { active: 'Active', revoked: 'Revoked', expired: 'Expired' };

/** Verified clinicians only (the route guard explains access to everyone else; this page never shows a fake list). */
export default function ClinicianDashboardPage() {
  const auth = useAuth();
  const repo = useRepository();
  const verified = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!verified) return;
    let active = true;
    repo
      .listClinicianAthletes()
      .then((athletes) => active && setState({ kind: 'ready', athletes }))
      .catch((err) => active && setState({ kind: 'error', message: userMessage(err, 'The shared passports could not be loaded.') }));
    return () => {
      active = false;
    };
  }, [repo, verified, attempt]);

  return (
    <div className="rec-page">
      <header className="rec-page__header">
        <p className="mg-eyebrow">Clinician</p>
        <h1 className="mg-display-m">Shared athletes</h1>
        <p className="mg-body-l mg-muted">Risk Passports that athletes have shared with you. Each one stays available until it expires or the athlete revokes it.</p>
        {verified && <span className="rec-tag">Verified clinician</span>}
      </header>
      {!verified ? (
        <p className="mg-body-l">Clinician access requires manual verification. No athlete data is shown.</p>
      ) : state.kind === 'loading' ? (
        <p className="mg-body-s mg-muted" role="status">
          Loading shared passports
        </p>
      ) : state.kind === 'error' ? (
        <ErrorState
          title="Shared passports could not load"
          body={<p>{state.message}</p>}
          onRetry={() => {
            setState({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      ) : state.athletes.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title="No shared passports yet"
          body={
            <p>
              An athlete shares their passport by sending you a one-time link. Open it while signed in to this account and the athlete appears
              here. The first verified clinician to open a link claims it.
            </p>
          }
        />
      ) : (
        <div className="rec-table-scroll" role="region" aria-label="Shared athletes table" tabIndex={0}>
          <table className="rec-table">
            <caption className="mg-visually-hidden">Athletes who shared their Risk Passport with you</caption>
            <thead>
              <tr>
                <th scope="col">Athlete</th>
                <th scope="col">Shared</th>
                <th scope="col">Access</th>
                <th scope="col">Latest assessment</th>
                <th scope="col" className="rec-num">
                  Assessments
                </th>
              </tr>
            </thead>
            <tbody>
              {state.athletes.map((a) => (
                <tr key={a.grantId}>
                  <th scope="row">
                    <Link className="rec-link" to={`/clinician/athletes/${encodeURIComponent(a.grantId)}`}>
                      {a.athleteLabel || 'Shared athlete'}
                    </Link>
                  </th>
                  <td>{formatDate(a.sharedAt)}</td>
                  <td>
                    {STATUS_TEXT[a.status]}
                    {a.status === 'active' && <span className="rec-clin__sub">Until {formatDate(a.expiresAt)}</span>}
                  </td>
                  <td>
                    {a.latest ? (
                      <span className="rec-clin__latest">
                        <RiskBadge status={a.latest.risk.status} category={a.latest.risk.category ?? null} score={a.latest.risk.score ?? null} />
                        <span className="mg-body-s mg-muted">
                          {typeLabel(a.latest.type)}, {formatDate(a.latest.createdAt)}
                        </span>
                      </span>
                    ) : (
                      'None'
                    )}
                  </td>
                  <td className="rec-num">{a.assessmentCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
