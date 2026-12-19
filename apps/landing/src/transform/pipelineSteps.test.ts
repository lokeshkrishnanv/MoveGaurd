/**
 * The step labels of the processing pipeline row ("Camera input", "Human pose tracking", ...) stay legible. Phone
 * emulation found them at 10 px and 45 % opacity (1.9:1 against the page in the light theme). They are now at least
 * 12 px at every width, never dimmed with opacity, and both of their colours meet WCAG AA for text (4.5:1) against the
 * page background in both themes. jsdom does no layout or cascade, so the stylesheets and tokens are read directly.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

const transform = read('./transform.css');
const landing = read('../styles/landing.css');
const tokens = read('../../../../packages/ui/src/styles/tokens.css');

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Declarations of every rule (at any nesting level) whose selector list is exactly `selector`. */
function rules(css: string, selector: string): string[] {
  return [...css.matchAll(new RegExp(`(?:^|[{};])\\s*${escape(selector)}\\s*\\{([^{}]*)\\}`, 'g'))].map((m) => m[1]!);
}

function value(decls: string, prop: string): string | null {
  const m = new RegExp(`(?:^|;)\\s*${escape(prop)}:\\s*([^;]+);`).exec(decls);
  return m ? m[1]!.trim() : null;
}

/** Custom properties of a theme: tokens, then the landing site's own, then the transformation section's. */
function themeVars(theme: 'light' | 'dark'): Map<string, string> {
  const vars = new Map<string, string>();
  const add = (decls: string) => {
    for (const m of decls.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars.set(m[1]!, m[2]!.trim());
  };
  for (const d of rules(tokens, ':root')) add(d);
  for (const d of rules(tokens, ":root,\n[data-theme='light']")) add(d);
  for (const d of rules(landing, ':root')) add(d);
  if (theme === 'dark') {
    for (const d of rules(tokens, "[data-theme='dark']")) add(d);
    for (const d of rules(landing, "[data-theme='dark']")) add(d);
  }
  for (const d of rules(transform, '.tf')) add(d);
  return vars;
}

/** Resolves `var(--a, fallback)` chains down to a hex colour. */
function resolve(expr: string, vars: Map<string, string>): string {
  const m = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(expr.trim());
  if (!m) return expr.trim();
  const own = vars.get(m[1]!);
  if (own !== undefined) return resolve(own, vars);
  expect(m[2], `${m[1]} has no value and no fallback`).toBeDefined();
  return resolve(m[2]!, vars);
}

function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Font size in CSS px (rem = 16 px), following tokens. */
function px(size: string, vars: Map<string, string>): number {
  const v = resolve(size, vars);
  const m = /^([\d.]+)(rem|px)$/.exec(v);
  expect(m, `font-size ${size} = ${v}`).not.toBeNull();
  return Number(m![1]) * (m![2] === 'rem' ? 16 : 1);
}

describe('pipeline step labels', () => {
  const step = rules(transform, '.tf-pipeline__step');

  it('are at least 12 px at every width, phones and short landscape screens included', () => {
    expect(step.length).toBeGreaterThanOrEqual(1);
    const sizes = step.map((d) => value(d, 'font-size')).filter((s): s is string => s !== null);
    expect(sizes.length).toBeGreaterThanOrEqual(1);
    for (const size of sizes) expect(px(size, themeVars('light'))).toBeGreaterThanOrEqual(12);
  });

  it('are never dimmed with opacity, in any state', () => {
    for (const sel of ['.tf-pipeline__step', '.tf-pipeline__step[data-active]', '.tf-pipeline__step[data-current]']) {
      for (const d of rules(transform, sel)) expect(value(d, 'opacity'), sel).toBeNull();
    }
  });

  it.each(['light', 'dark'] as const)('meet 4.5:1 against the page, before and after a step is reached (%s theme)', (theme) => {
    const vars = themeVars(theme);
    const page = resolve('var(--mg-bg)', vars);
    const pending = resolve(value(step[0]!, 'color')!, vars);
    const reached = resolve(value(rules(transform, '.tf-pipeline__step[data-active]')[0]!, 'color')!, vars);
    expect(contrast(pending, page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(reached, page)).toBeGreaterThanOrEqual(4.5);
    expect(reached).not.toBe(pending);
  });

  it('show a reached step by weight as well as colour while scrolling, and the current one with an underline', () => {
    const weight = rules(transform, '.tf__visual > .tf-pipeline > .tf-pipeline__step[data-active]').map((d) => value(d, 'font-weight'));
    expect(Number(weight[0])).toBeGreaterThanOrEqual(600);
    expect(value(rules(transform, '.tf-pipeline__step[data-current]')[0]!, 'text-decoration')).toMatch(/underline/);
  });
});
