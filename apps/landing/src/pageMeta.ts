/**
 * Titles, descriptions and social-card tags of each landing route, in one place. Used by the build (vite.config.ts
 * writes them, with absolute URLs from MOVEGUARD_LANDING_URL, into index.html, privacy.html, terms.html and 404.html
 * for crawlers that do not run JavaScript) and at runtime (lib/meta.ts updates them on client-side navigation).
 * Pure: no browser APIs and no build-time constants, so the Vite config can import it.
 */
export interface PageMetaEntry {
  /** Document and social-card title */
  title: string;
  /** Meta description (search results) */
  description: string;
  /** Shorter text for social cards (defaults to `description`) */
  socialDescription?: string;
  /** Route path, e.g. "/privacy" */
  path: string;
  /** Hide the page from search engines (404) */
  noindex?: boolean;
}

export const SITE_NAME = 'MoveGuard';

/** Short product description reused by the footer, metadata and social cards. */
export const SITE_DESCRIPTION =
  'MoveGuard uses your phone or computer camera to screen jumping, squatting and running movement, explains what it sees in plain language and suggests corrective exercises. A movement-screening tool, not a diagnosis.';

/** The 1200×630 social card in public/ (an illustration with a simulated skeleton, labelled as such). */
export const OG_IMAGE = {
  path: '/og-image.png',
  width: 1200,
  height: 630,
  alt: 'MoveGuard: Move better. Understand your movement. A simulated skeleton with knee alignment lines.',
} as const;

export const PAGE_META = {
  home: {
    title: 'MoveGuard | Understand how you move',
    description: SITE_DESCRIPTION,
    socialDescription:
      'Camera-based movement screening for jumping, squatting and running, with plain-language explanations and corrective routines. Video never leaves your device.',
    path: '/',
  },
  privacy: {
    title: 'Privacy policy | MoveGuard',
    description:
      'How MoveGuard handles your data: on-device video processing, what is stored in your browser, what the optional AI coach sends, and what cloud accounts would store.',
    path: '/privacy',
  },
  terms: {
    title: 'Terms of service | MoveGuard',
    description: 'The terms for using MoveGuard, a movement-screening tool that does not provide medical diagnosis.',
    path: '/terms',
  },
  notFound: {
    title: 'Page not found | MoveGuard',
    description: 'This page does not exist. Go back to the MoveGuard home page, open the app or read the FAQ.',
    path: '/404',
    noindex: true,
  },
} as const satisfies Record<string, PageMetaEntry>;

/** Absolute URL of a path on a site. */
export function absoluteUrl(path: string, siteUrl: string): string {
  return new URL(path, siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`).toString();
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Marks the generated block in index.html, so the build can swap it for another route's tags. */
export const META_START = '<!-- mg:page-meta -->';
export const META_END = '<!-- /mg:page-meta -->';

/**
 * The `<head>` tags of one page: title, description, robots, canonical and Open Graph / Twitter card tags, with
 * absolute URLs (crawlers ignore relative ones). Pages marked `noindex` get no canonical or og:url.
 */
export function pageMetaTags(page: PageMetaEntry, siteUrl: string): string {
  const social = page.socialDescription ?? page.description;
  const image = absoluteUrl(OG_IMAGE.path, siteUrl);
  const meta = (attr: 'name' | 'property', key: string, content: string | number) =>
    `<meta ${attr}="${key}" content="${escapeAttr(String(content))}" />`;
  const tags = [
    `<title>${escapeAttr(page.title)}</title>`,
    meta('name', 'description', page.description),
    meta('name', 'robots', page.noindex ? 'noindex' : 'index, follow'),
    ...(page.noindex ? [] : [`<link rel="canonical" href="${escapeAttr(absoluteUrl(page.path, siteUrl))}" />`]),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', social),
    ...(page.noindex ? [] : [meta('property', 'og:url', absoluteUrl(page.path, siteUrl))]),
    meta('property', 'og:image', image),
    meta('property', 'og:image:width', OG_IMAGE.width),
    meta('property', 'og:image:height', OG_IMAGE.height),
    meta('property', 'og:image:alt', OG_IMAGE.alt),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', page.title),
    meta('name', 'twitter:description', social),
    meta('name', 'twitter:image', image),
    meta('name', 'twitter:image:alt', OG_IMAGE.alt),
  ];
  return [META_START, ...tags, META_END].join('\n    ');
}
