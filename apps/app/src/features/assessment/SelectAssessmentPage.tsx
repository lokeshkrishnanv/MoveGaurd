/** Assessment selection (/assess): an editorial list of every supported protocol with a clear primary action each. */
import { useEffect, useState } from 'react';
import { listProtocols, type SessionCheckpoint } from '@moveguard/core';
import { Banner, Disclosure } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { getSessionStore } from '../../services/session';
import { ASSESSMENT_NAMES } from './results/resultsModel';
import { ADDITIONAL_TYPES, cameraLine, durationLine, splitUnfinished, viewLabel } from './select/selectModel';
import './assessment.css';

function useUnfinishedSessions(): SessionCheckpoint[] {
  const [sessions, setSessions] = useState<SessionCheckpoint[]>([]);
  useEffect(() => {
    let cancelled = false;
    try {
      getSessionStore()
        .listUnfinished()
        .then((list) => !cancelled && setSessions(list))
        .catch(() => undefined);
    } catch {
      // No session store on this device: nothing to recover.
    }
    return () => {
      cancelled = true;
    };
  }, []);
  return sessions;
}

export default function SelectAssessmentPage() {
  const protocols = listProtocols();
  const { waiting, resumable } = splitUnfinished(useUnfinishedSessions());

  return (
    <div className="sel">
      <header className="sel-header">
        <p className="mg-eyebrow">Assessments</p>
        <h1 className="mg-display-m">Choose an assessment</h1>
        <p className="mg-body-l">
          Each one takes a few minutes with a phone or laptop camera. MoveGuard tracks body positions as you move; no video is recorded.
        </p>
      </header>

      {waiting.length > 0 && (
        <Banner
          tone="info"
          title={`Your ${ASSESSMENT_NAMES[waiting[0]!.type].toLowerCase()} recording is waiting to be analysed`}
          action={
            <ButtonLink to={`/assess/session/${encodeURIComponent(waiting[0]!.clientSessionId)}/processing`} size="sm" variant="secondary">
              Analyse it now
            </ButtonLink>
          }
        >
          It is saved on this device.
        </Banner>
      )}
      {resumable.length > 0 && (
        <Banner
          tone="info"
          title={
            resumable.length === 1
              ? `You have an unfinished ${ASSESSMENT_NAMES[resumable[0]!.type].toLowerCase()} assessment`
              : `You have ${resumable.length} unfinished assessments`
          }
          action={
            <ButtonLink to="/assess/recover" size="sm" variant="secondary">
              Resume or discard
            </ButtonLink>
          }
        >
          Completed repetitions were saved when it stopped.
        </Banner>
      )}

      <ol className="sel-list">
        {protocols.map((p, i) => (
          <li key={p.type} className="sel-item">
            <div className="sel-item__lead">
              <span className="mg-data-xl sel-item__num" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="sel-item__titles">
                {ADDITIONAL_TYPES.has(p.type) && <p className="mg-eyebrow">Additional assessment</p>}
                <h2 className="mg-headline">{p.shortTitle}</h2>
                <p className="mg-data mg-muted">{durationLine(p)}</p>
                <p className="mg-label">{viewLabel(p.cameraSetup.view)}</p>
              </div>
            </div>
            <div className="sel-item__body">
              <p className="mg-body-l">{p.summary}</p>
              <dl className="sel-facts">
                <div>
                  <dt className="mg-label">What is measured</dt>
                  <dd>
                    <ul className="sel-bullets">
                      {p.measures.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
                <div>
                  <dt className="mg-label">Camera</dt>
                  <dd>{cameraLine(p)}</dd>
                  <dt className="mg-label">Equipment</dt>
                  <dd>
                    <ul className="sel-bullets">
                      {p.equipment.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
              </dl>
              <Disclosure summary="How to do it and stay safe" headingLevel={3}>
                <div className="sel-more">
                  <div>
                    <p className="mg-label">How to do it</p>
                    <ol className="sel-bullets sel-bullets--numbered">
                      {p.movementInstructions.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <p className="mg-label">Safety</p>
                    <ul className="sel-bullets">
                      {p.safety.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Disclosure>
              <div className="sel-item__action">
                <ButtonLink to={`/assess/${p.type}`}>
                  Set up {p.shortTitle.toLowerCase()}
                </ButtonLink>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
