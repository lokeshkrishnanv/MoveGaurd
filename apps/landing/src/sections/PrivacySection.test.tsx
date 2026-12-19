import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PrivacySection } from './PrivacySection';

describe('PrivacySection', () => {
  afterEach(() => cleanup());

  it('shows where data goes, including the optional AI coach branch, and marks physiotherapist sharing as unavailable', () => {
    render(
      <MemoryRouter>
        <PrivacySection />
      </MemoryRouter>,
    );
    const flow = screen.getByRole('list', { name: 'Where your data goes in the hosted version' });
    const steps = within(flow).getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    const coach = steps[3]!;
    expect(coach.getAttribute('data-optional')).toBe('true');
    expect(coach.textContent).toContain('Only if you ask');
    expect(coach.textContent).toContain('Google Gemini');
    expect(steps.slice(0, 3).every((s) => !s.hasAttribute('data-optional'))).toBe(true);

    const section = document.getElementById('privacy')!;
    expect(section.textContent).toContain('Sharing results with a physiotherapist is not available in the hosted version yet.');
    expect(section.textContent).not.toMatch(/everything stays/i);
    expect(screen.getByRole('link', { name: 'Read the privacy policy' }).getAttribute('href')).toBe('/privacy');
  });
});
