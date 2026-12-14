export type ThemePreference = 'system' | 'paper' | 'ink';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'paper', 'ink'];

/** "system" follows the OS (no attribute); "paper" and "ink" force a theme. */
export function applyTheme(
  preference: ThemePreference,
  root: HTMLElement = document.documentElement,
) {
  if (preference === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', preference);
  }
}
