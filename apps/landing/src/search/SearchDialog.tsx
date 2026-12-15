/**
 * Site search dialog: a combobox input controlling a listbox of results (ARIA 1.2 pattern).
 * Arrow keys move the active option, Enter opens it, Escape closes the dialog (Dialog handles focus return).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Dialog } from '@moveguard/ui';
import { getSearchIndex, type SearchEntry } from './searchIndex';
import { highlightParts, searchEntries, type Range } from './match';
import { SECTIONS } from '../sections/content';

export interface SearchDialogProps {
  open: boolean;
  onClose: () => void;
}

const SUGGESTIONS: readonly string[] = ['camera', 'video', 'risk score', 'knee', 'delete data', 'physiotherapist'];

function Highlighted({ text, ranges }: { text: string; ranges: readonly Range[] }) {
  return (
    <>
      {highlightParts(text, ranges).map((part, i) => (part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
    </>
  );
}

export function SearchDialog({ open, onClose }: SearchDialogProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const listId = `${uid}-results`;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const index = useMemo(() => getSearchIndex(), []);
  const hits = useMemo(() => searchEntries(index, query, 8), [index, query]);
  const quickLinks = useMemo(
    () => index.filter((e) => e.kind === 'section' && Object.values(SECTIONS).some((s) => `section-${s.id}` === e.id)),
    [index],
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const go = (entry: SearchEntry) => {
    onClose();
    navigate(`${entry.path}#${entry.hash}`);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (hits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + hits.length) % hits.length);
    } else if (e.key === 'Home' && e.ctrlKey) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && e.ctrlKey) {
      e.preventDefault();
      setActive(hits.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = hits[active];
      if (hit) go(hit.entry);
    }
  };

  const activeId = hits[active] ? `${uid}-opt-${hits[active].entry.id}` : undefined;
  const trimmed = query.trim();
  const status =
    trimmed.length === 0 ? '' : hits.length === 0 ? `No results for “${trimmed}”` : `${hits.length} result${hits.length === 1 ? '' : 's'}`;

  return (
    <Dialog open={open} onClose={onClose} title="Search the site" size="md" initialFocusRef={inputRef} className="lp-search">
      <div className="lp-search__field">
        <label htmlFor={`${uid}-input`} className="mg-visually-hidden">
          Search MoveGuard
        </label>
        <input
          ref={inputRef}
          id={`${uid}-input`}
          className="lp-search__input"
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={hits.length > 0}
          aria-controls={listId}
          aria-activedescendant={activeId}
          autoComplete="off"
          spellCheck={false}
          placeholder="Search sections, FAQ and policies"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <p className="lp-search__status" role="status" aria-live="polite">
        {status}
      </p>
      <ul ref={listRef} id={listId} role="listbox" aria-label="Search results" className="lp-search__results" hidden={hits.length === 0}>
        {hits.map((hit, i) => (
          <li
            key={hit.entry.id}
            id={`${uid}-opt-${hit.entry.id}`}
            role="option"
            aria-selected={i === active}
            className="lp-search__option"
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => i !== active && setActive(i)}
            onClick={() => go(hit.entry)}
          >
            <span className="lp-search__context">{hit.entry.context}</span>
            <span className="lp-search__title">
              <Highlighted text={hit.entry.title} ranges={hit.titleRanges} />
            </span>
            <span className="lp-search__snippet">
              <Highlighted text={hit.snippet} ranges={hit.snippetRanges} />
            </span>
          </li>
        ))}
      </ul>
      {trimmed.length === 0 && (
        <div className="lp-search__empty">
          <p className="lp-search__hint">Try a search such as:</p>
          <ul className="lp-search__chips">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button type="button" className="lp-search__chip" onClick={() => { setQuery(s); inputRef.current?.focus(); }}>
                  {s}
                </button>
              </li>
            ))}
          </ul>
          <p className="lp-search__hint">Or jump to a section:</p>
          <ul className="lp-search__quick">
            {quickLinks.map((e) => (
              <li key={e.id}>
                <button type="button" className="lp-search__quick-link" onClick={() => go(e)}>
                  <span className="lp-search__context">{e.context}</span>
                  <span>{e.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="lp-search__keys" aria-hidden="true">
        <kbd>↑</kbd> <kbd>↓</kbd> to move · <kbd>Enter</kbd> to open · <kbd>Esc</kbd> to close
      </p>
    </Dialog>
  );
}
