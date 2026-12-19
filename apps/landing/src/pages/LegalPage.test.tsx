import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { formatLegalDate, LEGAL_UPDATED } from '../config';
import PrivacyPage from './PrivacyPage';
import TermsPage from './TermsPage';

function lastUpdated(page: ReactNode) {
  render(<MemoryRouter>{page}</MemoryRouter>);
  const time = document.querySelector('.lp-legal__updated time')!;
  return { iso: time.getAttribute('dateTime'), text: time.textContent };
}

describe('legal pages "Last updated"', () => {
  afterEach(() => cleanup());

  it('formats ISO dates the same way in every time zone', () => {
    expect(formatLegalDate('2026-12-19')).toBe('19 December 2026');
    expect(formatLegalDate('2026-01-01')).toBe('1 January 2026');
  });

  it('shows each document’s own date, with a matching machine-readable value', () => {
    expect(lastUpdated(<PrivacyPage />)).toEqual({ iso: LEGAL_UPDATED.privacy, text: formatLegalDate(LEGAL_UPDATED.privacy) });
    cleanup();
    expect(lastUpdated(<TermsPage />)).toEqual({ iso: LEGAL_UPDATED.terms, text: formatLegalDate(LEGAL_UPDATED.terms) });
  });

  it('dates the privacy policy rewrite for the AI coach, and keeps the unchanged terms date', () => {
    expect(LEGAL_UPDATED.privacy).toBe('2026-12-19');
    expect(LEGAL_UPDATED.terms).toBe('2026-12-14');
  });
});
