import { useState } from 'react';
import type { AssessmentRecord, Baseline } from '@moveguard/core';
import { BaselineCompare, Button, ConfirmDialog, useToast } from '@moveguard/ui';
import { useRepository, userMessage } from '../../../services/data';
import { ASSESSMENT_NAMES, baselineGapText, buildBaselineView, formatDate, scoreDeltaText } from './resultsModel';
import { ResultSection } from './ResultSection';

export interface BaselineSectionProps {
  record: AssessmentRecord;
  baselines: Baseline[];
  /** the current baseline assessment, when the record has no stored comparison */
  baselineRecord?: AssessmentRecord | null;
  onBaselinesChange: (baselines: Baseline[]) => void;
}

/** Comparison with the user's own baseline, or the action to make this assessment the baseline. */
export function BaselineSection({ record, baselines, baselineRecord = null, onBaselinesChange }: BaselineSectionProps) {
  const repository = useRepository();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = buildBaselineView(record, baselines, baselineRecord);
  if (view.kind === 'unavailable') return null;
  const name = ASSESSMENT_NAMES[record.type].toLowerCase();

  async function setBaseline() {
    setError(null);
    try {
      const saved = await repository.setBaseline(record.type, record.id);
      onBaselinesChange([...baselines.filter((b) => b.type !== saved.type), saved]);
      setConfirming(false);
      toast.show({ title: 'Baseline set', body: `Future ${name} assessments will be compared with this one.`, tone: 'success' });
    } catch (err) {
      setError(userMessage(err, 'We could not set your baseline. Please try again.'));
    }
  }

  const replacing = view.kind === 'comparison' || (view.kind === 'can_set' && view.hasOther);

  return (
    <ResultSection
      id="res-baseline"
      title="Baseline comparison"
      intro="Your baseline is one of your own assessments that you choose as a reference. It is not a population norm."
    >
      {view.kind === 'is_baseline' && (
        <p className="mg-body-l">This assessment is your {name} baseline. Your next {name} assessments will be compared with it.</p>
      )}
      {view.kind === 'comparison' && (
        <>
          {typeof view.scoreDelta === 'number' && <p className="mg-body-l">{scoreDeltaText(view.scoreDelta)}</p>}
          <BaselineCompare
            items={view.rows}
            title="Compared with your baseline"
            baselineLabel={`Baseline (${formatDate(view.baselineDate)})`}
            currentLabel="This assessment"
            showTitle={false}
            description="Changes smaller than the minimal detectable change are shown as stable."
          />
        </>
      )}
      {view.kind === 'can_set' && (
        <p className="mg-body-l">
          {view.hasOther
            ? baselineGapText(view.reason, name)
            : `You have not set a ${name} baseline yet. Setting one lets you see how your movement changes over time.`}
        </p>
      )}
      {view.kind !== 'is_baseline' && (
        <div className="res-actions-row">
          <Button variant={view.kind === 'can_set' && !view.hasOther ? 'primary' : 'secondary'} onClick={() => setConfirming(true)}>
            {replacing ? 'Use this as my new baseline' : 'Set this as my baseline'}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={replacing ? 'Use this assessment as your new baseline?' : 'Set this assessment as your baseline?'}
        description={
          replacing
            ? `Future ${name} assessments will be compared with this one instead of your current baseline. Your assessments are not changed.`
            : `Future ${name} assessments will be compared with this one.`
        }
        confirmLabel={replacing ? 'Use as new baseline' : 'Set as baseline'}
        busyLabel="Saving"
        onConfirm={setBaseline}
        onCancel={() => {
          setConfirming(false);
          setError(null);
        }}
        error={error}
      />
    </ResultSection>
  );
}
