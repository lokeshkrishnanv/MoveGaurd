/** "After the assessment" is a numbered sequence that says when each step happens, with no decorative icons. */
import { describe, expect, it, vi } from 'vitest';
import { render, within } from '@testing-library/react';
import { getCue } from '@moveguard/core';
import { SPOKEN_CUE_EXAMPLES } from './content';

vi.mock('./capabilities/RigLoop', () => ({ RigLoop: () => <div data-testid="rig-loop" /> }));

const { AFTER_STEPS, Capabilities } = await import('./Capabilities');

describe('Capabilities: after the assessment', () => {
  it('lists routine, coaching and re-test in order, each with when it happens and its anchor', () => {
    render(<Capabilities />);
    const list = document.querySelector('ol.lp-caps__after-list') as HTMLOListElement;
    const steps = within(list).getAllByRole('listitem').filter((li) => li.parentElement === list);
    expect(steps.map((li) => li.id)).toEqual(['capability-exercises', 'capability-coaching', 'capability-progress']);
    steps.forEach((li, i) => {
      expect(li.querySelector('.lp-caps__after-num')!.textContent).toBe(`0${i + 1}`);
      expect(li.querySelector('.lp-caps__after-when')!.textContent).toBe(AFTER_STEPS[i]!.when);
    });
    // No decorative icon above the headings (DESIGN_SYSTEM.md section 6).
    expect(list.querySelector('svg')).toBeNull();
    const cues = within(steps[1]!).getByRole('list', { name: 'Examples of spoken cues' });
    expect(within(cues).getAllByRole('listitem').map((li) => li.textContent)).toEqual(SPOKEN_CUE_EXAMPLES.map((id) => `“${getCue(id)!.text}”`));
  });
});
