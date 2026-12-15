import { useMemo } from 'react';
import type { AssessmentRecord } from '@moveguard/core';
import { PoseCanvas, PoseReplay } from '@moveguard/ui';
import { ASSESSMENT_NAMES } from './resultsModel';
import { makeReplayAnnotator, pickKeyFrameStills } from './replayAnnotations';
import { ResultSection } from './ResultSection';

/** Annotated skeleton replay with key frames, plus the important frames as captioned stills. */
export function ReplaySection({ record, title = 'Movement replay' }: { record: AssessmentRecord; title?: string }) {
  const { replay } = record;
  const tags = record.risk.status === 'scored' ? record.risk.tags : [];
  const annotate = useMemo(() => makeReplayAnnotator(replay, record.type, record.view, tags), [replay, record.type, record.view, tags]);
  const stills = useMemo(() => pickKeyFrameStills(replay), [replay]);
  const hasFrames = replay.landmarks.some((f) => f !== null);
  const name = ASSESSMENT_NAMES[record.type].toLowerCase();

  return (
    <ResultSection
      id="res-replay"
      title={title}
      intro={
        record.view === 'frontal'
          ? 'Your tracked skeleton, never video. Dashed lines join hip, knee and ankle; the arcs show how far each knee moved inward.'
          : 'Your tracked skeleton, never video. The arc shows your knee bend on the side nearer the camera; the dashed line shows trunk lean.'
      }
    >
      {hasFrames ? (
        <>
          <PoseReplay
            fps={replay.fps}
            t={replay.t}
            landmarks={replay.landmarks}
            keyFrames={replay.keyFrames}
            video={replay.video}
            annotate={annotate}
            label={`Skeleton replay of your ${name}`}
            className="res-replay"
          />
          {stills.length > 0 && (
            <div className="res-stills">
              <h3 className="mg-title">Important moments</h3>
              <ul className="res-stills__list">
                {stills.map((s) => (
                  <li key={s.index}>
                    <figure className="res-still">
                      <PoseCanvas
                        landmarks={replay.landmarks[s.index] ?? null}
                        video={replay.video}
                        annotations={annotate(s.index)}
                        label={`${s.label}, still frame`}
                        className="res-still__canvas"
                      />
                      <figcaption className="mg-body-s">
                        {s.label}
                        <span className="mg-data mg-muted res-still__time">{(s.t / 1000).toFixed(1)} s</span>
                      </figcaption>
                    </figure>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p>No body positions were recorded, so there is nothing to replay.</p>
      )}
    </ResultSection>
  );
}
