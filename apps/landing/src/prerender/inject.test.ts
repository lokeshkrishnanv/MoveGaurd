import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertStaticMarkup, EMPTY_ROOT, injectShell, SHELL_ROOT_ATTR } from './inject';

const page = (root = EMPTY_ROOT) => `<!doctype html><html><head><title>t</title></head><body>${root}<noscript>x</noscript></body></html>`;

describe('putting the static page into the built HTML', () => {
  it('fills the empty #root, marks it with the route and leaves the rest of the file alone', () => {
    const html = injectShell(page(), 'privacy', '<main id="main">Privacy</main>');
    expect(html).toBe(page(`<div id="root" ${SHELL_ROOT_ATTR}="privacy"><main id="main">Privacy</main></div>`));
  });

  it('refuses a file without exactly one empty #root, so a changed index.html cannot drop the static page quietly', () => {
    expect(() => injectShell('<body><div id="root" class="x"></div></body>', 'home', '<p>x</p>')).toThrow(/exactly one/);
    expect(() => injectShell(page(EMPTY_ROOT + EMPTY_ROOT), 'home', '<p>x</p>')).toThrow(/exactly one/);
  });

  it('refuses markup that the Content-Security-Policy would block', () => {
    for (const bad of ['<script>alert(1)</script>', '<a href="#" onclick="x()">a</a>', '<img src="x" onerror=x>', '<a href="javascript:void(0)">a</a>']) {
      expect(() => assertStaticMarkup(bad), bad).toThrow();
      expect(() => injectShell(page(), 'home', bad), bad).toThrow();
    }
  });

  it('accepts ordinary text that only mentions these words', () => {
    expect(() => assertStaticMarkup('<p>Scripts, online help and the onboarding: JavaScript: on.</p>')).not.toThrow();
  });

  it('matches the mount point of index.html', () => {
    const index = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../index.html'), 'utf8');
    expect(index.split(EMPTY_ROOT)).toHaveLength(2);
  });
});
