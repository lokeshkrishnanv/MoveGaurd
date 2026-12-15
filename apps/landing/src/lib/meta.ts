/** Per-route document metadata (title, description, canonical URL, social cards). */
import { useEffect } from 'react';
import { siteUrl } from '../config';

export interface PageMeta {
  title: string;
  description: string;
  /** Route path, e.g. "/privacy" */
  path: string;
  /** Hide the page from search engines (404) */
  noindex?: boolean;
}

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
  document.title = meta.title;
  setMeta('name', 'description', meta.description);
  setMeta('property', 'og:title', meta.title);
  setMeta('property', 'og:description', meta.description);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', siteUrl('/og-image.png'));
  setMeta('name', 'twitter:title', meta.title);
  setMeta('name', 'twitter:description', meta.description);
  setMeta('name', 'twitter:image', siteUrl('/og-image.png'));
  setMeta('name', 'robots', meta.noindex ? 'noindex' : 'index, follow');
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = url;
}

export function usePageMeta(meta: PageMeta): void {
  const { title, description, path, noindex } = meta;
  useEffect(() => {
    applyPageMeta({ title, description, path, noindex });
  }, [title, description, path, noindex]);
}
