import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { META_END, META_START, PAGE_META, pageMetaTags } from './pageMeta';

const SITE = 'https://moveguard-rho.vercel.app';

function attr(html: string, selector: RegExp): string | null {
  return selector.exec(html)?.[1] ?? null;
}

describe('build-time page metadata', () => {
  it('uses absolute URLs for the canonical link, og:url and the card images', () => {
    const html = pageMetaTags(PAGE_META.privacy, SITE);
    expect(attr(html, /<link rel="canonical" href="([^"]+)"/)).toBe(`${SITE}/privacy`);
    expect(attr(html, /property="og:url" content="([^"]+)"/)).toBe(`${SITE}/privacy`);
    expect(attr(html, /property="og:image" content="([^"]+)"/)).toBe(`${SITE}/og-image.png`);
    expect(attr(html, /name="twitter:image" content="([^"]+)"/)).toBe(`${SITE}/og-image.png`);
    expect(attr(html, /name="twitter:card" content="([^"]+)"/)).toBe('summary_large_image');
    expect(html).toContain('<title>Privacy policy | MoveGuard</title>');
    expect(html.startsWith(META_START) && html.endsWith(META_END)).toBe(true);
  });

  it('gives every route its own title and description, and the home page its social text', () => {
    const home = pageMetaTags(PAGE_META.home, `${SITE}/`);
    expect(attr(home, /<link rel="canonical" href="([^"]+)"/)).toBe(`${SITE}/`);
    expect(attr(home, /property="og:description" content="([^"]+)"/)).toBe(PAGE_META.home.socialDescription);
    expect(attr(home, /name="description" content="([^"]+)"/)).toBe(PAGE_META.home.description);
    const titles = Object.values(PAGE_META).map((p) => p.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('marks the 404 page noindex, without a canonical address', () => {
    const html = pageMetaTags(PAGE_META.notFound, SITE);
    expect(attr(html, /name="robots" content="([^"]+)"/)).toBe('noindex');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('og:url');
  });

  it('escapes text placed in attributes', () => {
    const html = pageMetaTags({ title: 'A "quoted" <b> & title', description: 'x', path: '/' }, SITE);
    expect(html).toContain('<title>A &quot;quoted&quot; &lt;b&gt; &amp; title</title>');
    expect(html).toContain('content="A &quot;quoted&quot; &lt;b&gt; &amp; title"');
  });

  it('is wired into index.html through the page-meta marker (no relative social image left behind)', () => {
    const index = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8');
    expect(index).toContain(META_START);
    expect(index).not.toMatch(/og:image|twitter:image|<title>/);
    expect(index).toContain('<link rel="manifest" href="/site.webmanifest" />');
    expect(index.indexOf('name="theme-color"')).toBeLessThan(index.indexOf('/theme-init.js'));
  });
});
