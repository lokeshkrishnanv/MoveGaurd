// @vitest-environment node
/**
 * The build-time static page (render.tsx), rendered the way the build renders it: in plain Node, with no window or
 * document, so anything in its module graph that touches the browser while loading or rendering fails here.
 * markup.test.tsx checks the structure and accessibility of the same HTML in a DOM.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_URL, appLink } from '../config';
import { HERO_COPY, STATEMENTS } from '../hero/copy';
import { assertStaticMarkup, type ShellRoute } from './inject';
import { renderShell } from './render';

const ROUTES: readonly ShellRoute[] = ['home', 'privacy', 'terms', 'notFound'];
const here = dirname(fileURLToPath(import.meta.url));

/** The `<a>` whose text is `name`, as markup. */
function anchor(html: string, name: string): string {
  const found = [...html.matchAll(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>/g)].map((m) => m[0]).filter((a) => a.replace(/<[^>]+>/g, '') === name);
  expect(found, name).toHaveLength(1);
  return found[0]!;
}

describe('build-time static page, rendered in Node', () => {
  it('renders every route without window or document', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    for (const route of ROUTES) expect(renderShell(route).length, route).toBeGreaterThan(1000);
  });

  it('home: the hero headline and supporting text, both calls to action, the first to the app URL', () => {
    const html = renderShell('home');
    expect(html).toContain(`<h1 class="mg-hero__title" id="mg-hero-title">${HERO_COPY.title}</h1>`);
    expect(html).toContain(`<p class="mg-hero__lead-text">${HERO_COPY.lead}</p>`);
    expect(html).toContain(STATEMENTS.a.headline);
    expect(appLink('/')).toBe(`${APP_URL}/`);
    expect(anchor(html, HERO_COPY.primaryCta)).toContain(`href="${APP_URL}/"`);
    expect(anchor(html, HERO_COPY.secondaryCta)).toContain(`href="#${HERO_COPY.explainerId}"`);
    expect(anchor(html, 'Get started')).toContain(`href="${APP_URL}/"`);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });

  it('contains nothing the Content-Security-Policy blocks (no scripts, inline handlers or javascript: URLs)', () => {
    for (const route of ROUTES) {
      const html = renderShell(route);
      expect(() => assertStaticMarkup(html)).not.toThrow();
      expect(html).not.toMatch(/<script|\son[a-z]+=|javascript:/i);
    }
  });
});

/** Relative and workspace imports of a module, without type-only imports and stylesheets. */
function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const re = /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[2]) continue;
    const spec = m[3] ?? m[4]!;
    if (!/\.(css|svg|png|json)$/.test(spec)) specs.push(spec);
  }
  return specs;
}

const WORKSPACE: Record<string, string> = {
  '@moveguard/ui': resolve(here, '../../../../packages/ui/src/index.ts'),
  '@moveguard/core': resolve(here, '../../../../packages/core/src/index.ts'),
};

function resolveModule(from: string, spec: string): string | null {
  if (WORKSPACE[spec]) return WORKSPACE[spec]!;
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')];
  return candidates.find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate)) ?? null;
}

describe('build-time static page: module graph', () => {
  it('never pulls in three.js, React Three Fiber, the 3D models or the app shell', () => {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const queue = [join(here, 'render.tsx')];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const spec of importsOf(file)) {
        const target = resolveModule(file, spec);
        if (target) queue.push(target);
        else if (!spec.startsWith('.')) packages.add(spec);
      }
    }
    const files = [...seen].map((f) => f.replace(/\\/g, '/'));
    for (const reached of ['/landing/src/hero/copy.ts', '/landing/src/config.ts', '/landing/src/pages/legalContent.ts', '/packages/ui/src/index.ts']) {
      expect(files.some((f) => f.endsWith(reached)), reached).toBe(true);
    }
    expect(packages.has('react-dom/server')).toBe(true);
    expect([...packages].filter((p) => /^(three|@react-three\/|postprocessing|@vercel\/analytics)/.test(p))).toEqual([]);
    expect(files.filter((f) => /\/src\/(models|transform|hero\/scene)\//.test(f) || /\/src\/(App|Root|main)\.tsx$/.test(f))).toEqual([]);
  });
});
