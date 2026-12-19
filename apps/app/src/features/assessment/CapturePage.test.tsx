/**
 * The capture address names the recorded session (?resume=<clientSessionId>) from its first stored checkpoint on, so
 * a reload during recording must reopen that session (camera checks, then the person confirms), while the address
 * of a session that was finished, is being analysed or was discarded must never offer to resume it.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, synthesizeSession, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { MemorySessionStore, setSessionStoreForTests } from '../../services/session';
import CapturePage from './CapturePage';
import { BLOCKED_COPY } from './capture/copy';

vi.mock('./capture/CaptureScreen', () => ({
  CaptureScreen: (props: { resume?: SessionCheckpoint }) => (
    <p>{props.resume ? `Resume flow for ${props.resume.clientSessionId} (${props.resume.completedRepCount} reps)` : 'Fresh camera setup'}</p>
  ),
}));

function checkpoint(id: string, status: SessionStatus, patch: Partial<SessionCheckpoint> = {}): SessionCheckpoint {
  const startedAt = new Date(Date.now() - 120_000).toISOString();
  const session = { ...synthesizeSession({ type: 'squat', reps: 2, seed: 5, leadOutSec: 0.3, startedAt }), clientSessionId: id };
  return {
    clientSessionId: id,
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status,
    startedAt,
    updatedAt: startedAt,
    completedRepCount: session.reps.length,
    session,
    writerId: 'page-before-reload',
    ...patch,
  };
}

async function storeWith(...cps: SessionCheckpoint[]): Promise<void> {
  const store = new MemorySessionStore();
  for (const cp of cps) await store.save(cp);
  setSessionStoreForTests(store);
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/assess/:type/capture" element={<CapturePage />} />
        <Route path="/results/:assessmentId" element={<p>Results page</p>} />
        <Route path="/assess/session/:clientSessionId/processing" element={<p>Processing page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  setSessionStoreForTests(null);
});

describe('CapturePage with ?resume=', () => {
  it('reopens the session after a reload during recording, with its saved reps', async () => {
    // The last checkpoint before the reload may still say "recording" (the page had no time to store "interrupted").
    await storeWith(checkpoint('s-reload', 'recording'));
    renderAt('/assess/squat/capture?resume=s-reload');
    expect(await screen.findByText('Resume flow for s-reload (2 reps)')).toBeTruthy();
  });

  it('also reopens a session stored as interrupted or paused', async () => {
    await storeWith(checkpoint('s-int', 'interrupted', { interruption: { reason: 'page_hidden', at: new Date().toISOString() } }));
    renderAt('/assess/squat/capture?resume=s-int');
    expect(await screen.findByText(/^Resume flow for s-int/)).toBeTruthy();
  });

  it('sends a finished session to its results instead of offering to resume it', async () => {
    await storeWith(checkpoint('s-done', 'completed', { assessmentId: 'a-1' }));
    renderAt('/assess/squat/capture?resume=s-done');
    expect(await screen.findByText('Results page')).toBeTruthy();
    expect(screen.queryByText(/Resume flow/)).toBeNull();
  });

  it('sends a session that is being analysed to the processing page', async () => {
    await storeWith(checkpoint('s-proc', 'processing'));
    renderAt('/assess/squat/capture?resume=s-proc');
    expect(await screen.findByText('Processing page')).toBeTruthy();
    expect(screen.queryByText(/Resume flow/)).toBeNull();
  });

  it('explains a discarded session instead of resuming it', async () => {
    await storeWith(checkpoint('s-gone', 'abandoned'));
    renderAt('/assess/squat/capture?resume=s-gone');
    expect(await screen.findByText(BLOCKED_COPY.abandoned.title)).toBeTruthy();
    expect(screen.queryByText(/Resume flow/)).toBeNull();
  });

  it('opens a fresh camera setup without the parameter', async () => {
    await storeWith(checkpoint('s-other', 'paused'));
    renderAt('/assess/squat/capture');
    expect(await screen.findByText('Fresh camera setup')).toBeTruthy();
  });
});
