/**
 * Text links used as actions get a 44 px hit area on touch screens, checked in the stylesheets themselves (jsdom does no
 * layout). Phone emulation (docs/TESTING-PHONES.md) measured them at 21 to 26 px tall: the dashboard's "View this
 * result", "All progress" and "View routine", the recent-activity and assessment-history titles, the progress page's
 * "Your routine" and the Settings policy links. The hit area is an invisible pseudo-element, so the text and the layout
 * do not move, and it exists only under `(pointer: coarse)`, so mouse and trackpad layouts are unchanged.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const SHEETS = {
  records: read('./records.css'),
  dashboard: read('./dashboard.css'),
  progress: read('../progress/progress.css'),
  app: read('../../styles/app.css'),
};

/** Contents of every `@media <query> { ... }` block (brace-matched). */
function mediaBlocks(css: string, query: string): string[] {
  const out: string[] = [];
  const head = `@media ${query}`;
  for (let at = css.indexOf(head); at >= 0; at = css.indexOf(head, at + head.length)) {
    const open = css.indexOf('{', at);
    let depth = 1;
    let i = open + 1;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
    }
    out.push(css.slice(open + 1, i - 1));
  }
  return out;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Declarations of the rule whose selector is exactly `selector`, or null. */
function declarations(scope: string, selector: string): string | null {
  const m = new RegExp(`(^|[}\\s])${escape(selector)}\\s*\\{([^}]*)\\}`).exec(scope);
  return m ? m[2]! : null;
}

/** Stylesheet text outside every `@media` block. */
function topLevel(css: string): string {
  let out = '';
  let depth = 0;
  let inMedia = false;
  for (let i = 0; i < css.length; i++) {
    if (!inMedia && depth === 0 && css.startsWith('@media', i)) inMedia = true;
    const c = css[i];
    if (c === '{') depth++;
    if (!inMedia) out += c;
    if (c === '}') {
      depth--;
      if (depth === 0) inMedia = false;
    }
  }
  return out;
}

const LINKS: ReadonlyArray<[keyof typeof SHEETS, string]> = [
  ['records', '.rec-link:not(p .rec-link)'],
  ['dashboard', 'a.rec-dash__activity-title'],
  ['progress', '.rec-progress__history-title'],
  ['app', '.app-linklist a'],
];

describe('text links on touch screens', () => {
  it.each(LINKS)('%s.css gives %s an invisible hit area at least 44 px tall', (sheet, selector) => {
    const coarse = mediaBlocks(SHEETS[sheet], '(pointer: coarse)').join('\n');
    const link = declarations(coarse, selector);
    const area = declarations(coarse, `${selector}::after`);
    expect(link, `${selector} under (pointer: coarse)`).not.toBeNull();
    expect(link).toMatch(/position:\s*relative/);
    expect(area, `${selector}::after under (pointer: coarse)`).not.toBeNull();
    expect(area).toMatch(/content:\s*''/);
    expect(area).toMatch(/position:\s*absolute/);
    expect(area).toMatch(/height:\s*max\(100%,\s*44px\)/);
    // centred on the link, so it reaches the same distance above and below the text
    expect(area).toMatch(/top:\s*50%/);
    expect(area).toMatch(/transform:\s*translateY\(-50%\)/);
  });

  it.each(LINKS)('%s.css leaves %s unchanged for a mouse or trackpad', (sheet, selector) => {
    expect(declarations(topLevel(SHEETS[sheet]), `${selector}::after`)).toBeNull();
    const base = selector.replace(/:not\(.*\)$/, '');
    for (const rule of topLevel(SHEETS[sheet]).matchAll(new RegExp(`${escape(base)}[^{,]*\\{([^}]*)\\}`, 'g'))) {
      expect(rule[1]).not.toMatch(/min-height|position:/);
    }
  });

  it('keeps links inside running text at the height of their line', () => {
    document.body.innerHTML = `
      <p>You can download or delete them in <span><a class="rec-link" href="/settings">Settings</a></span>.</p>
      <p>Reminders appear here in the app. <a class="rec-link" href="/settings">Change interval</a></p>
      <div class="rec-dash__score-facts"><a class="rec-link mg-body-s" href="/results/1">View this result</a></div>
      <div class="rec-section__head"><h2>Progress overview</h2><a class="rec-link" href="/progress">All progress</a></div>`;
    const matched = [...document.querySelectorAll('.rec-link')].filter((a) => a.matches(LINKS[0]![1])).map((a) => a.textContent);
    expect(matched).toEqual(['View this result', 'All progress']);
    document.body.innerHTML = '';
  });
});
