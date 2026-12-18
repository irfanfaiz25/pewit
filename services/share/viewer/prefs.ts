// The reader's own choices for the page (Phase 12D): theme and text size. They are kept in this browser only
// (localStorage, one key), never sent anywhere, and they apply to every shared page the reader opens. The system
// settings stay the default: nothing is stored until the reader chooses.

export const THEMES = ['system', 'light', 'dark'] as const;
export const SIZES = ['small', 'medium', 'large'] as const;
export type Theme = (typeof THEMES)[number];
export type Size = (typeof SIZES)[number];

export interface Prefs {
  theme: Theme;
  size: Size;
}

export const DEFAULT_PREFS: Prefs = { theme: 'system', size: 'medium' };
export const PREFS_KEY = 'pewit.share.prefs';

/** localStorage, or null where the browser refuses it (some private modes). */
export function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme);
const isSize = (value: unknown): value is Size => SIZES.includes(value as Size);

/** What this browser kept, or the defaults. Anything unreadable or unknown falls back to the default, one by one. */
export function readPrefs(storage: Storage | null): Prefs {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(PREFS_KEY) ?? 'null');
    if (typeof parsed === 'object' && parsed !== null) {
      const { theme, size } = parsed as Record<string, unknown>;
      return {
        theme: isTheme(theme) ? theme : DEFAULT_PREFS.theme,
        size: isSize(size) ? size : DEFAULT_PREFS.size,
      };
    }
  } catch {
    // Unreadable or no storage: the defaults.
  }
  return { ...DEFAULT_PREFS };
}

/** Keeps the choices, or forgets them when they are the defaults. A refusing browser keeps them until close. */
export function savePrefs(storage: Storage | null, prefs: Prefs): void {
  try {
    if (prefs.theme === DEFAULT_PREFS.theme && prefs.size === DEFAULT_PREFS.size)
      storage?.removeItem(PREFS_KEY);
    else storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or a full disk: the choice lasts until the page closes.
  }
}

/** Puts the choices on the page: attributes on `<html>`, which the stylesheet reads. The defaults leave none. */
export function applyPrefs(root: HTMLElement, prefs: Prefs): void {
  if (prefs.theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', prefs.theme);
  if (prefs.size === 'medium') root.removeAttribute('data-size');
  else root.setAttribute('data-size', prefs.size);
}
