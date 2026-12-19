/**
 * Puts the build-time static page (render.tsx) into a built HTML file. Pure string work with no browser APIs and no
 * JSX, so vite.config.ts can import it.
 */

/** The routes the build writes a static page for. */
export type ShellRoute = 'home' | 'privacy' | 'terms' | 'notFound';

/** Set on #root while it holds the static page (its value is the route); main.tsx reads it, Root removes it. */
export const SHELL_ROOT_ATTR = 'data-mg-shell';

/** The empty mount point in index.html. */
export const EMPTY_ROOT = '<div id="root"></div>';

/**
 * Markup that must never appear in the static page: the site's Content-Security-Policy (script-src 'self') blocks
 * inline scripts, inline event handlers and javascript: URLs, and the page is meant to work before any script runs.
 */
const FORBIDDEN: readonly [RegExp, string][] = [
  [/<script\b/i, 'a <script> element'],
  [/<[a-z][^>]*\son[a-z]+\s*=/i, 'an inline event handler'],
  [/<[a-z][^>]*=\s*["']?\s*javascript:/i, 'a javascript: URL'],
];

/** Throws when the static page contains markup the CSP would block. */
export function assertStaticMarkup(shellHtml: string): void {
  for (const [pattern, what] of FORBIDDEN) {
    if (pattern.test(shellHtml)) throw new Error(`moveguard-site-meta: the static page contains ${what}`);
  }
}

/**
 * Returns `html` with the static page of `route` inside #root. Throws unless the file has exactly one empty
 * `<div id="root"></div>`, so a change to index.html cannot silently drop the static page.
 */
export function injectShell(html: string, route: ShellRoute, shellHtml: string): string {
  const at = html.indexOf(EMPTY_ROOT);
  if (at < 0 || html.indexOf(EMPTY_ROOT, at + EMPTY_ROOT.length) >= 0) {
    throw new Error(`moveguard-site-meta: expected exactly one ${EMPTY_ROOT} in the built HTML`);
  }
  assertStaticMarkup(shellHtml);
  const root = `<div id="root" ${SHELL_ROOT_ATTR}="${route}">${shellHtml}</div>`;
  return html.slice(0, at) + root + html.slice(at + EMPTY_ROOT.length);
}
