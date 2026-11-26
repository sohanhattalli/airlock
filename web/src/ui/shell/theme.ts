import { useSyncExternalStore } from 'react';
import type { ThemeName } from '../theme/palette';

const KEY = 'airlock-theme';
const listeners = new Set<() => void>();

const read = (): ThemeName =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

/** Applies a theme to <html> and remembers it in this browser; dark is the default. */
export function setTheme(theme: ThemeName): void {
  if (theme === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage can be blocked; the theme still applies for this visit.
  }
  for (const l of listeners) l();
}

/** The current theme; re-renders when it changes. index.html applies the saved one before paint. */
export function useTheme(): ThemeName {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => 'dark',
  );
}
