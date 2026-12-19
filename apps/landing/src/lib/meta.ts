/**
 * Per-route document metadata (title, description, canonical URL, social cards), updated on client-side navigation.
 * The same values are written into the static HTML at build time (pageMeta.ts, vite.config.ts).
 */
import { useEffect } from 'react';
import { siteUrl } from '../config';
import { OG_IMAGE, type PageMetaEntry } from '../pageMeta';

export type PageMeta = PageMetaEntry;

function setMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyPageMeta(meta: PageMeta): void {
  if (typeof document === 'undefined') return;
  const url = siteUrl(meta.path);
  const social = meta.socialDescription ?? meta.description;
  document.title = meta.title;
  setMeta('name', 'description', meta.description);
  setMeta('property', 'og:title', meta.title);
  setMeta('property', 'og:description', social);
  setMeta('property', 'og:image', siteUrl(OG_IMAGE.path));
  setMeta('name', 'twitter:title', meta.title);
  setMeta('name', 'twitter:description', social);
  setMeta('name', 'twitter:image', siteUrl(OG_IMAGE.path));
  setMeta('name', 'robots', meta.noindex ? 'noindex' : 'index, follow');
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const ogUrl = document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (meta.noindex) {
    // A page that should not be indexed has no canonical address.
    canonical?.remove();
    ogUrl?.remove();
    return;
  }
  setMeta('property', 'og:url', url);
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = url;
}

export function usePageMeta(meta: PageMeta): void {
  const { title, description, socialDescription, path, noindex } = meta;
  useEffect(() => {
    applyPageMeta({ title, description, socialDescription, path, noindex });
  }, [title, description, socialDescription, path, noindex]);
}
