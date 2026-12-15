/** Protocol (/assess/:type): full instructions, camera diagram, safety and the pre-assessment pain check. */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getProtocol, listProtocols } from '@moveguard/core';
import { Banner, Button, RadioGroup } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { CameraDiagram } from './protocol/CameraDiagram';
import { cameraLine, durationLine, isAssessmentType, viewLabel } from './select/selectModel';
import './assessment.css';

const SINGLE_VIEW_NOTE =
  'Some patterns cannot be assessed from a single 2D view. MoveGuard measures only what this camera angle can show and marks anything else as not measured.';

type PainAnswer = 'no' | 'yes';

export default function ProtocolPage() {
  const { type } = useParams();
  const navigate = useNavigate();
  const [pain, setPain] = useState<PainAnswer | undefined>(undefined);

  if (!isAssessmentType(type)) {
    return (
      <PageMessage eyebrow="Assessments" title="We do not have that assessment" actions={<ButtonLink to="/assess">See all assessments</ButtonLink>}>
        <p>MoveGuard offers these assessments:</p>
        <ul className="sel-bullets">
          {listProtocols().map((p) => (
            <li key={p.type}>
              <Link to={`/assess/${p.type}`}>{p.title}</Link>
            </li>
          ))}
        </ul>
      </PageMessage>
    );
  }

  const p = getProtocol(type);
  const start = (painReported: boolean) => navigate(`/assess/${type}/capture`, { state: { painReported } });

  return (
    <div className="proto">
      <p className="proto-back">
        <Link to="/assess">All assessments</Link>
      </p>
      <header className="proto-header">
        <p className="mg-eyebrow">
          {viewLabel(p.cameraSetup.view)} · {durationLine(p)}
        </p>
        <h1 className="mg-display-m">{p.title}</h1>
        <p className="mg-body-l">{p.summary}</p>
      </header>

      <section className="proto-section" aria-labelledby="proto-camera">
        <h2 id="proto-camera" className="mg-headline">
          Set up your camera
        </h2>
        <div className="proto-camera">
          <CameraDiagram setup={p.cameraSetup} />
          <div>
            <p className="mg-title">{cameraLine(p)}</p>
            <ol className="sel-bullets sel-bullets--numbered">
              {p.cameraSetup.instructions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
        <Banner tone="info" title="About camera angles">
          {p.cameraSetup.secondViewNote ?? SINGLE_VIEW_NOTE}
        </Banner>
      </section>

      <section className="proto-section proto-split" aria-labelledby="proto-how">
        <div>
          <h2 id="proto-how" className="mg-headline">
            How to do it
          </h2>
          <ol className="sel-bullets sel-bullets--numbered">
            {p.movementInstructions.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
        <div>
          <h2 className="mg-headline">What is measured</h2>
          <ul className="sel-bullets">
            {p.measures.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="proto-section proto-split" aria-labelledby="proto-safety">
        <div>
          <h2 id="proto-safety" className="mg-headline">
            Safety
          </h2>
          <ul className="sel-bullets">
            {p.safety.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mg-headline">Equipment</h2>
          <ul className="sel-bullets">
            {p.equipment.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="proto-section proto-check" aria-labelledby="proto-check">
        <h2 id="proto-check" className="mg-headline">
          Before you start
        </h2>
        <RadioGroup<PainAnswer>
          label="Do you currently have pain, swelling or an injury in your legs, hips or back?"
          options={[
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes' },
          ]}
          value={pain}
          onChange={setPain}
          orientation="horizontal"
        />
        {pain === 'yes' && (
          <Banner tone="caution" title="Please check with a professional first">
            We recommend speaking with a qualified healthcare professional, such as a physiotherapist or doctor, before doing this assessment.
            You can stop here, or continue as a screening only. No exercise routine will be generated.
          </Banner>
        )}
        <div className="proto-actions">
          {pain === 'yes' ? (
            <>
              <Button onClick={() => start(true)}>Continue as a screening only</Button>
              <ButtonLink to="/dashboard" variant="secondary">
                Stop here
              </ButtonLink>
            </>
          ) : (
            <Button onClick={() => start(false)} disabled={pain !== 'no'}>
              Start camera setup
            </Button>
          )}
        </div>
        {pain === undefined && <p className="mg-body-s mg-muted">Answer the question above to continue.</p>}
      </section>
    </div>
  );
}
