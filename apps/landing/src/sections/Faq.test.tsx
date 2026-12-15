import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { Faq, faqIdFromHash } from './Faq';
import { FAQ_ITEMS } from './faqContent';

function NavigateButton({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)}>
      go
    </button>
  );
}

const trigger = (question: string) => screen.getByRole('button', { name: question });

describe('FAQ deep links', () => {
  afterEach(() => cleanup());

  it('maps #faq-<slug> hashes to items and ignores anything else', () => {
    expect(faqIdFromHash('#faq-video')).toBe('faq-video');
    expect(faqIdFromHash('#faq-unknown')).toBeNull();
    expect(faqIdFromHash('#privacy')).toBeNull();
  });

  it('renders every question as a collapsed accordion item with its anchor id', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Faq />
      </MemoryRouter>,
    );
    for (const f of FAQ_ITEMS) {
      expect(document.getElementById(`faq-${f.slug}`)).not.toBeNull();
      expect(trigger(f.question).getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('opens the linked question on load and when the hash changes later', () => {
    render(
      <MemoryRouter initialEntries={['/#faq-video']}>
        <Faq />
        <NavigateButton to="/#faq-delete-data" />
      </MemoryRouter>,
    );
    expect(trigger('Does video leave the device?').getAttribute('aria-expanded')).toBe('true');
    expect(trigger('How can I delete my data?').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(trigger('How can I delete my data?').getAttribute('aria-expanded')).toBe('true');
    // Each answer offers a copy-link button for its own anchor.
    expect(screen.getByRole('button', { name: 'Copy link to “How can I delete my data?”' })).toBeTruthy();
  });
});
