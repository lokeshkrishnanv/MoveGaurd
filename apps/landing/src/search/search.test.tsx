import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { buildSearchIndex } from './searchIndex';
import { findRanges, highlightParts, makeSnippet, searchEntries, tokenize } from './match';
import { SearchDialog } from './SearchDialog';
import { FAQ_ITEMS } from '../sections/faqContent';
import { CAPABILITIES } from '../sections/content';
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../pages/legalContent';

describe('search index', () => {
  const index = buildSearchIndex();

  it('covers sections, capabilities, every FAQ question and every legal heading', () => {
    const titles = index.map((e) => e.title);
    for (const f of FAQ_ITEMS) expect(titles).toContain(f.question);
    for (const c of CAPABILITIES) expect(titles).toContain(c.title);
    for (const s of [...PRIVACY_SECTIONS, ...TERMS_SECTIONS]) expect(titles).toContain(s.title);
    expect(index.some((e) => e.kind === 'section' && e.hash === 'how-it-works')).toBe(true);
    expect(new Set(index.map((e) => e.id)).size).toBe(index.length);
  });

  it('points legal results to their routes and FAQ results to deep links', () => {
    const terms = index.find((e) => e.id === 'terms-liability')!;
    expect(terms.path).toBe('/terms');
    expect(terms.hash).toBe('liability');
    const faq = index.find((e) => e.kind === 'faq' && e.title === 'Does video leave the device?')!;
    expect(faq.hash).toBe('faq-video');
  });
});

describe('search matching', () => {
  const index = buildSearchIndex();

  it('tokenises and requires every word to match a word start', () => {
    expect(tokenize('  Video, LEAVE device ')).toEqual(['video', 'leave', 'device']);
    expect(searchEntries(index, 'video leave')[0]!.entry.title).toBe('Does video leave the device?');
    expect(searchEntries(index, 'ideo')).toEqual([]);
    expect(searchEntries(index, '   ')).toEqual([]);
  });

  it('ranks title matches first', () => {
    const hits = searchEntries(index, 'delete data');
    expect(hits[0]!.entry.title).toBe('How can I delete my data?');
  });

  it('finds legal content and limits results', () => {
    expect(searchEntries(index, 'liability').some((h) => h.entry.path === '/terms')).toBe(true);
    expect(searchEntries(index, 'the', 5).length).toBeLessThanOrEqual(5);
  });

  it('highlights matches in titles and snippets', () => {
    expect(findRanges('Knee alignment and knees', ['knee'])).toEqual([
      [0, 4],
      [19, 23],
    ]);
    expect(highlightParts('Knee alignment', [[0, 4]])).toEqual([
      { text: 'Knee', match: true },
      { text: ' alignment', match: false },
    ]);
    const long = `${'lorem ipsum '.repeat(30)}camera frames are processed ${'dolor sit '.repeat(20)}`;
    const { snippet, ranges } = makeSnippet(long, ['camera']);
    expect(snippet.startsWith('… ')).toBe(true);
    expect(snippet.endsWith(' …')).toBe(true);
    expect(snippet.slice(ranges[0]![0], ranges[0]![1])).toBe('camera');
  });
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.hash}</output>;
}

describe('search dialog keyboard navigation', () => {
  afterEach(() => cleanup());

  function setup() {
    let closed = 0;
    render(
      <MemoryRouter initialEntries={['/']}>
        <SearchDialog open onClose={() => closed++} />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    return { closed: () => closed };
  }

  it('exposes combobox/listbox semantics and moves the active option with the arrow keys', () => {
    setup();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'camera' } });
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]!.id);
    expect(options[0]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1]!.id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe(options[options.length - 1]!.id);
  });

  it('opens the active result with Enter and closes the dialog', () => {
    const { closed } = setup();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'liability' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(closed()).toBe(1);
    expect(screen.getByTestId('location').textContent).toBe('/terms#liability');
  });

  it('announces when nothing matches', () => {
    setup();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzzqqq' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(document.querySelector('.lp-search__status')?.textContent).toContain('No results');
  });
});
