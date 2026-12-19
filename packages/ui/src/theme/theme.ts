/**
 * Theme persistence shared by the landing site and the app.
 * The pre-paint script (public/theme-init.js in each app) applies the stored theme before React loads.
 */
export type ThemeName = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'mg-theme';

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getStoredTheme(): ThemeName | null {
  const v = safeStorage()?.getItem(THEME_STORAGE_KEY);
  return v === 'light' || v === 'dark' ? v : null;
}

export function getSystemTheme(): ThemeName {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getCurrentTheme(): ThemeName {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
  }
  return getStoredTheme() ?? getSystemTheme();
}

/** Browser UI colour (`<meta name="theme-color">`) for each theme: the page background tokens (--mg-bg). */
export const THEME_COLORS: Readonly<Record<ThemeName, string>> = { light: '#fbf8f2', dark: '#161513' };

/**
 * Points every `<meta name="theme-color">` at the active theme's background, so the browser's address and tab bars
 * follow the chosen theme rather than the system setting. (The media-query metas in index.html only cover the time
 * before a theme is known.)
 */
export function applyThemeColor(theme: ThemeName): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', THEME_COLORS[theme]));
}

// The pre-paint script may have applied a stored or ?theme= choice that differs from the system setting.
if (typeof document !== 'undefined') applyThemeColor(getCurrentTheme());

type Listener = (theme: ThemeName) => void;
const listeners = new Set<Listener>();

/** Another tab changed the stored theme: apply it here too (without writing storage again). */
function onStorage(event: StorageEvent): void {
  if (event.key !== THEME_STORAGE_KEY) return;
  const next = event.newValue;
  if ((next === 'light' || next === 'dark') && next !== getCurrentTheme()) setTheme(next, { persist: false });
}

function syncAcrossTabs(active: boolean): void {
  if (typeof window === 'undefined') return;
  if (active) window.addEventListener('storage', onStorage);
  else window.removeEventListener('storage', onStorage);
}

let transitionTimer: ReturnType<typeof setTimeout> | undefined;

/** Apply + persist. `animate` adds a short global colour transition (skipped under reduced motion). */
export function setTheme(theme: ThemeName, options: { animate?: boolean; persist?: boolean } = {}): void {
  const { animate = true, persist = true } = options;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (animate && !reduce) {
      root.classList.add('mg-theme-transition');
      // A second toggle mid-transition restarts the window instead of cutting it short.
      clearTimeout(transitionTimer);
      transitionTimer = setTimeout(() => root.classList.remove('mg-theme-transition'), 700);
    }
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    applyThemeColor(theme);
  }
  if (persist) {
    try {
      safeStorage()?.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage full or blocked (private mode): the theme still applies for this page view.
    }
  }
  listeners.forEach((l) => l(theme));
}

/** Notified after every `setTheme` (including changes made in another tab while someone is subscribed). */
export function subscribeTheme(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) syncAcrossTabs(true);
  return () => {
    if (listeners.delete(listener) && listeners.size === 0) syncAcrossTabs(false);
  };
}

/** Flips between light and dark and persists the choice. */
export function toggleTheme(options: { animate?: boolean; persist?: boolean } = {}): ThemeName {
  const next: ThemeName = getCurrentTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next, options);
  return next;
}
