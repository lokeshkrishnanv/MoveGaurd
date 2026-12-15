import { useCallback, useSyncExternalStore } from 'react';
import { getCurrentTheme, setTheme as applyTheme, subscribeTheme, type ThemeName } from './theme';

export interface UseThemeResult {
  theme: ThemeName;
  isDark: boolean;
  /** Applies, persists and broadcasts the theme to every subscriber (other toggles included). */
  setTheme: (theme: ThemeName) => void;
  toggleTheme: () => void;
}

const serverTheme = (): ThemeName => 'light';

/** The active page theme, kept in sync with `setTheme` calls anywhere on the page (and in other tabs). */
export function useTheme(): UseThemeResult {
  const theme = useSyncExternalStore(subscribeTheme, getCurrentTheme, serverTheme);
  const setTheme = useCallback((next: ThemeName) => applyTheme(next), []);
  const toggleTheme = useCallback(() => applyTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark'), []);
  return { theme, isDark: theme === 'dark', setTheme, toggleTheme };
}
