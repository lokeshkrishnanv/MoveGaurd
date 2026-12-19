/**
 * Build-time static page of each landing route (vite.config.ts puts it into index.html, privacy.html, terms.html and
 * 404.html). It paints as soon as the HTML and CSS arrive, before any JavaScript runs; main.tsx then mounts React
 * with createRoot, whose first commit replaces it (see prerender/handover.ts).
 *
 * Only server-safe modules belong in this graph: the shell components, content constants and @moveguard/ui
 * primitives. Never three.js, React Three Fiber, the models or anything that touches `window` when imported
 * (render.test.tsx renders it in a plain Node environment and walks its imports).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { SkipLink, ThemeToggle } from '@moveguard/ui';
import type { ShellRoute } from './inject';
import { ShellFooter, ShellHeader } from './ShellChrome';
import { ShellHero } from './ShellHero';
import { LEGAL_PAGES, ShellLegal, ShellNotFound } from './ShellPages';

export type { ShellRoute } from './inject';

/**
 * The header's theme switch for each theme. ThemeToggle renders the light state on the server, so the dark one is
 * the same markup with the dark rest state, which ThemeToggle.css draws from `data-state` alone.
 */
export function themeSwitchMarkup(): { light: string; dark: string } {
  const light = renderToStaticMarkup(<ThemeToggle size="sm" className="lp-header__theme" inert />);
  const dark = light.replace('aria-checked="false"', 'aria-checked="true"').replace('data-state="light"', 'data-state="dark"');
  if (!light.includes('data-state="light"') || dark === light) {
    throw new Error('prerender: ThemeToggle no longer renders data-state="light" on the server; update themeSwitchMarkup');
  }
  return { light, dark };
}

function Page({ route }: { route: ShellRoute }) {
  switch (route) {
    case 'home':
      return <ShellHero />;
    case 'privacy':
    case 'terms':
      return <ShellLegal page={LEGAL_PAGES[route]} />;
    case 'notFound':
      return <ShellNotFound />;
  }
}

/** The App shell of `route` (App.tsx): skip link, header, main and footer. */
export function Shell({ route, themeSwitches }: { route: ShellRoute; themeSwitches: { light: string; dark: string } }) {
  const onHome = route === 'home';
  return (
    <>
      <SkipLink href="#main">Skip to content</SkipLink>
      <ShellHeader onHome={onHome} themeSwitches={themeSwitches} />
      <main id="main" tabIndex={-1}>
        <Page route={route} />
      </main>
      <ShellFooter onHome={onHome} />
    </>
  );
}

/** Static HTML of `route`, for #root. */
export function renderShell(route: ShellRoute): string {
  return renderToStaticMarkup(<Shell route={route} themeSwitches={themeSwitchMarkup()} />);
}
