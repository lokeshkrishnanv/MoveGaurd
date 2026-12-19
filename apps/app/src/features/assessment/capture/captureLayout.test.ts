// @vitest-environment node
/**
 * Phone layout rules of the live capture screen that jsdom cannot lay out, checked in the stylesheet itself. Both
 * regressions were found with phone emulation (docs/TESTING-PHONES.md):
 * - the visually hidden check labels inside the scrolling guidance panel escaped it and made the whole capture screen
 *   scroll on phones (the document was 1,075 px tall on an 844 px screen);
 * - a phone turned sideways stacked a 200 px strip of picture above a panel whose Pause and Finish buttons had to be
 *   scrolled into view.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./capture.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Declarations of the first top-level rule for `selector` (outside media queries), or of the rule inside `media`. */
function block(selector: string, media?: string): string {
  let scope = css;
  if (media) {
    const start = css.indexOf(`@media ${media}`);
    expect(start, `@media ${media}`).toBeGreaterThanOrEqual(0);
    scope = css.slice(start);
  }
  const at = scope.search(new RegExp(`(^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`));
  expect(at, selector).toBeGreaterThanOrEqual(0);
  const open = scope.indexOf('{', at);
  return scope.slice(open + 1, scope.indexOf('}', open));
}

describe('capture screen phone layout', () => {
  it('makes the guidance panel the containing block of its absolutely positioned content', () => {
    const panel = block('.cap__panel');
    expect(panel).toMatch(/position:\s*relative/);
    expect(panel).toMatch(/overflow-y:\s*auto/);
  });

  it('puts the picture and the guidance side by side on a phone turned sideways', () => {
    const media = '(max-width: 899px) and (max-height: 560px) and (orientation: landscape)';
    expect(block('.cap__body', media)).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+\S/);
    expect(block('.cap__panel', media)).toMatch(/max-height:\s*none/);
    // after the stacked phone rules, so it wins over them
    expect(css.indexOf(`@media ${media}`)).toBeGreaterThan(css.indexOf('@media (max-width: 899px) {'));
  });
});
