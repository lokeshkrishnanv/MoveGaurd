/** The product demonstration is visibly labelled as simulated data next to the replay and the result numbers. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { Demo, DEMO_SCORE_CAPTION } from './Demo';
import { DEMO_DATA_LABEL, DEMO_SCORE_SOURCE } from './demo/demoModel';

describe('Demo labelling', () => {
  afterEach(() => cleanup());

  it('labels the demonstration data, the replay and the result as simulated', async () => {
    // jsdom has no IntersectionObserver, so the section counts as near the viewport and computes at once.
    render(<Demo />);
    const note = screen.getByRole('note');
    expect(note.textContent).toContain(`${DEMO_DATA_LABEL}.`);
    expect(note.textContent).toContain(`Score source: ${DEMO_SCORE_SOURCE}.`);

    const panel = await screen.findByRole('group', { name: 'Demonstration result' }, { timeout: 10_000 });
    expect(within(panel).getByText(DEMO_SCORE_CAPTION)).toBeTruthy();
    expect(DEMO_SCORE_CAPTION).toBe('Development heuristic (not validated) · simulated data');
    expect(document.querySelector('.lp-demo__stage .lp-demo__tag')?.textContent).toBe('Simulated');
  }, 15_000);
});
