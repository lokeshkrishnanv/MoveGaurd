/** Loads one assessment with the context the results page needs (baselines, current routine). */
import { useCallback, useEffect, useState } from 'react';
import type { AssessmentRecord, Baseline, RoutinePlan } from '@moveguard/core';
import { ApiError, useRepository, userMessage } from '../../../services/data';

export type ResultsState =
  | { status: 'loading' }
  | { status: 'not_found' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      record: AssessmentRecord;
      baselines: Baseline[];
      routine: RoutinePlan | null;
      /** the current baseline of this type, loaded when the record has no stored comparison (null otherwise) */
      baselineRecord: AssessmentRecord | null;
    };

export function useResultsData(assessmentId: string | undefined) {
  const repository = useRepository();
  const [state, setState] = useState<ResultsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!assessmentId) {
      setState({ status: 'not_found' });
      return;
    }
    setState({ status: 'loading' });
    (async () => {
      try {
        const record = await repository.getAssessment(assessmentId);
        const [baselines, routine] = await Promise.all([
          repository.listBaselines().catch(() => [] as Baseline[]),
          repository.getCurrentRoutine().catch(() => null),
        ]);
        // Recorded before a baseline was set: the stored record has no comparison, so compare on this page.
        const current = baselines.find((b) => b.type === record.type);
        const needsBaseline = !!current && current.assessmentId !== record.id && !record.baselineComparison?.items.length;
        const baselineRecord = current && needsBaseline ? await repository.getAssessment(current.assessmentId).catch(() => null) : null;
        if (!cancelled) setState({ status: 'ready', record, baselines, routine, baselineRecord });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 404 || err.code === 'not_found')) setState({ status: 'not_found' });
        else setState({ status: 'error', message: userMessage(err, 'We could not load this assessment. Please try again.') });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [assessmentId, repository, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const setBaselines = useCallback((baselines: Baseline[]) => {
    setState((s) => (s.status === 'ready' ? { ...s, baselines } : s));
  }, []);

  return { state, reload, setBaselines };
}
