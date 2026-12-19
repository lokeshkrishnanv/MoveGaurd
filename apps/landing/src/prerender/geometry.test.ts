/**
 * shell.css draws the hero's rest wipe (State B right of the line through the object zone's centre) from numbers
 * that live in hero.css and Hero.tsx. The browser checks show the static page and React's first frame matching to
 * the pixel; this test fails when one of those numbers changes, so the static patch is updated with it.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VARIATION, getVariation } from '../hero/variations';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(resolve(src, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const heroCss = read('hero/hero.css');
const heroTsx = readFileSync(resolve(src, 'hero/Hero.tsx'), 'utf8');
const shellCss = read('prerender/shell.css');

const WIDE = '@media (min-width: 900px) and (min-aspect-ratio: 1/1)';

/** Declarations of the first rule for `selector` in `css`, after `from` (an index into css). */
function rule(css: string, selector: string, from = 0): string {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('static hero wipe follows the hero layout', () => {
  it('uses the hero’s wide-layout media query', () => {
    expect(heroCss).toContain(WIDE);
    expect(shellCss).toContain(WIDE);
  });

  it('stacked: window from 56 px above the object zone to 28 px below the statement, right of the zone’s centre', () => {
    const stage = rule(heroCss, '.mg-hero__stage');
    expect(stage).toMatch(/justify-self:\s*end/);
    const width = Number(/width:\s*(\d+)%/.exec(stage)![1]);
    const top = Number(/margin-top:\s*(\d+)px/.exec(stage)![1]);
    expect(heroTsx).toMatch(/const STACKED_WINDOW_TOP = 56;/);
    expect(heroTsx).toMatch(/figure\.y \+ figure\.height\) \+ 28\)/);
    expect(heroCss).toMatch(/'stage stage'\s*'statement figure'/);
    const patch = rule(shellCss, '.mg-hero .mg-hero__layer--b.lp-shell-patch');
    expect(patch).toContain('grid-row: stage-start / figure-end');
    expect(patch).toContain(`margin: calc(${top}px - 56px) -100vw -28px ${100 - width / 2}%`);
  });

  it('wide: the whole hero, right of the centre of the object zone', () => {
    const wideHero = heroCss.indexOf(WIDE);
    expect(rule(heroCss, '.mg-hero__stage', wideHero)).toMatch(/grid-column:\s*1 \/ 5/);
    expect(rule(heroCss, '.mg-hero__inner')).toMatch(/padding:\s*var\(--hero-pad-top\) var\(--mg-margin\) var\(--hero-pad-bottom\)/);
    const patch = rule(shellCss, '.mg-hero .mg-hero__layer--b.lp-shell-patch', shellCss.indexOf(WIDE));
    expect(patch).toContain('grid-column: 1 / 5');
    expect(patch).toContain('margin: calc(-1 * var(--hero-pad-top)) -100vw calc(-1 * var(--hero-pad-bottom)) 50%');
  });

  it('starts from the default variation’s accents, as Hero writes them on mount', () => {
    const v = getVariation(DEFAULT_VARIATION);
    const hero = rule(heroCss, '.mg-hero');
    expect(hero).toContain(`--hero-accent: ${v.accent};`);
    expect(hero).toContain(`--hero-accent-ink: ${v.ink};`);
    expect(hero).toContain(`--hero-accent-2: ${v.secondary};`);
  });

  it('hides the first-load screen once the visitor has seen the static page', () => {
    expect(rule(shellCss, '[data-mg-static-seen] .lp-first-load')).toMatch(/display:\s*none/);
    expect(read('styles/landing.css')).toContain('.lp-first-load {');
  });
});
