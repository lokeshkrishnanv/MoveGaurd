/**
 * Developer simulation (/dev/simulate, QA only; registered only when VITE_DEV_TOOLS=true): saves a synthetic
 * session to the session store and runs the real processing pipeline end to end.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { extractFeatures } from '@moveguard/core';
import { Banner, Button, Checkbox, RadioGroup } from '@moveguard/ui';
import { useRepository, userMessage } from '../../../services/data';
import { getSessionStore } from '../../../services/session';
import { SIMULATION_BANNER } from '../results/resultsModel';
import { SIM_SCENARIOS, buildSimCheckpoint } from './scenarios';
import '../assessment.css';

export default function SimulateSessionPage() {
  const navigate = useNavigate();
  const repository = useRepository();
  const [scenarioId, setScenarioId] = useState(SIM_SCENARIOS[0]!.id);
  const [painReported, setPainReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storeMissing, setStoreMissing] = useState(false);
  const scenario = SIM_SCENARIOS.find((s) => s.id === scenarioId) ?? SIM_SCENARIOS[0]!;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const checkpoint = buildSimCheckpoint(scenario, { painReported });
      let store;
      try {
        store = getSessionStore();
      } catch {
        setStoreMissing(true);
        setError('The session store is not available in this build, so the processing page cannot load the session.');
        return;
      }
      await store.save(checkpoint);
      navigate(`/assess/session/${encodeURIComponent(checkpoint.clientSessionId)}/processing`);
    } catch (err) {
      setError(userMessage(err, 'The simulated session could not be saved.'));
    } finally {
      setBusy(false);
    }
  }

  /** Fallback when the session store is missing: stores the assessment directly (skips the processing page). */
  async function runDirect() {
    setBusy(true);
    setError(null);
    try {
      const { session } = buildSimCheckpoint(scenario, { painReported });
      const record = await repository.createAssessment(session, extractFeatures(session));
      navigate(`/results/${encodeURIComponent(record.id)}`);
    } catch (err) {
      setError(userMessage(err, 'The simulated assessment could not be stored.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dev-sim">
      <Banner tone="attention" title={SIMULATION_BANNER}>
        This page exists only in developer builds. It generates synthetic movement with fixed seeds and runs it through the real analysis
        pipeline.
      </Banner>
      <header className="sel-header">
        <p className="mg-eyebrow">Developer tools</p>
        <h1 className="mg-display-m">Simulate an assessment</h1>
      </header>
      <RadioGroup
        label="Scenario"
        options={SIM_SCENARIOS.map((s) => ({ value: s.id, label: s.label, description: s.expectation }))}
        value={scenarioId}
        onChange={setScenarioId}
      />
      <Checkbox label="Report pain before the assessment (no routine is generated)" checked={painReported} onChange={(e) => setPainReported(e.currentTarget.checked)} />
      <div className="proto-actions">
        <Button onClick={() => void run()} loading={busy} loadingText="Generating">
          Run through processing
        </Button>
        {storeMissing && (
          <Button variant="secondary" onClick={() => void runDirect()} disabled={busy}>
            Store directly and open results
          </Button>
        )}
      </div>
      {error && (
        <p className="mg-body-s" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
