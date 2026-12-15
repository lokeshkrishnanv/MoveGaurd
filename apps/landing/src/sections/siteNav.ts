/** Primary navigation targets (home-page section ids), in the same order as the sections on the page. */
export interface NavItem {
  id: string;
  label: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'home', label: 'Home' },
  { id: 'movement-analysis', label: 'Movement analysis' },
  { id: 'features', label: 'Features' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'about', label: 'About' },
  { id: 'faq', label: 'FAQ' },
];

/** Every home-page section in page order (used for active-section tracking). */
export const PAGE_SECTIONS: readonly string[] = [
  'home',
  'movement-analysis',
  'why',
  'features',
  'demo',
  'how-it-works',
  'privacy',
  'about',
  'faq',
];

/** Focusable elements inside a container, in DOM order. */
export function focusableWithin(root: HTMLElement): HTMLElement[] {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true');
}
