import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { ErrorBoundary } from '@moveguard/ui';
import { Faq, faqIdFromHash } from './Faq';
import { FAQ_ITEMS } from './faqContent';
import { idFromHash, useHashScroll } from '../lib/scroll';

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

describe('malformed URL fragments', () => {
  afterEach(() => cleanup());

  function HashScroller() {
    useHashScroll();
    return null;
  }

  it('decode to the raw text instead of throwing', () => {
    expect(idFromHash('#faq-video')).toBe('faq-video');
    expect(idFromHash('#caf%C3%A9')).toBe('café');
    expect(idFromHash('#%')).toBe('%');
    expect(idFromHash('#%E0%A4%A')).toBe('%E0%A4%A');
    expect(faqIdFromHash('#%')).toBeNull();
    expect(faqIdFromHash('#%E0%A4%A')).toBeNull();
  });

  it.each(['/#%', '/#%E0%A4%A', '/privacy#%E0'])('do not crash a page opened at %s', (path) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <ErrorBoundary title="This page could not be displayed">
          <HashScroller />
          <Faq />
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.queryByText('This page could not be displayed')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Frequently asked questions' })).toBeTruthy();
    for (const f of FAQ_ITEMS) expect(trigger(f.question).getAttribute('aria-expanded')).toBe('false');
  });
});

describe('FAQ answers match the hosted app', () => {
  afterEach(() => cleanup());
  const answer = (slug: string) => FAQ_ITEMS.find((f) => f.slug === slug)!.answer.join(' ');

  it('describes the optional AI coach instead of claiming everything stays in the browser', () => {
    expect(answer('what-is-moveguard')).toMatch(/unless you use the optional AI coach/);
    expect(answer('what-is-moveguard')).toMatch(/any question you type/);
    expect(answer('what-is-moveguard')).not.toMatch(/everything stays/);
    const video = answer('video');
    expect(video).toMatch(/^No\. Camera frames are processed in memory/);
    expect(video).toMatch(/only when you press Explain, Ask or Listen/);
    expect(video).toMatch(/Google Gemini/);
    expect(video).toMatch(/Ask also sends your question and the recent conversation/);
    expect(video).toMatch(/Listen sends the coach’s answer text to ElevenLabs/);
    expect(video).toMatch(/never sent/);
  });

  it('says plainly that physiotherapist sharing is not available yet', () => {
    expect(answer('physiotherapists')).toMatch(/^Not in the hosted version yet\./);
  });

  it('shows the corrected intro', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Faq />
      </MemoryRouter>,
    );
    const intro = document.querySelector('.lp-faq__intro')!.textContent!;
    expect(intro).toMatch(/An optional AI coach can explain a result when you ask it to/);
    expect(intro).not.toMatch(/entirely on your device/);
  });
});
