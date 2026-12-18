// The row of page options under the title (Phase 12D): download, theme and text size.

import { downloadMarkdown } from './download';
import { applyPrefs, savePrefs, SIZES, THEMES, type Prefs, type Size, type Theme } from './prefs';

/** What the row says, in the page's language. */
export interface ToolStrings {
  tools: string;
  download: string;
  theme: string;
  themes: Record<Theme, string>;
  textSize: string;
  sizes: Record<Size, string>;
}

export interface ToolOptions {
  strings: ToolStrings;
  markdown: string;
  title: string;
  prefs: Prefs;
  storage: Storage | null;
  /** The element that carries the choices (`<html>`). */
  root: HTMLElement;
}

/** A group of buttons of which one is on, said to a screen reader by `aria-pressed`. */
function group<T extends string>(
  label: string,
  values: readonly T[],
  names: Record<T, string>,
  current: T,
  className: string,
  choose: (value: T) => void,
): HTMLElement {
  const box = document.createElement('div');
  box.className = `group ${className}`;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  const buttons = values.map((value) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset['value'] = value;
    button.textContent =
      value === 'small' || value === 'medium' || value === 'large' ? 'A' : names[value];
    button.setAttribute('aria-label', names[value]);
    button.title = names[value];
    button.setAttribute('aria-pressed', String(value === current));
    button.addEventListener('click', () => {
      choose(value);
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    });
    return button;
  });
  box.append(...buttons);
  return box;
}

/** Builds the row. A choice is applied at once and kept in this browser. */
export function buildTools(options: ToolOptions): HTMLElement {
  const { strings, prefs, storage, root } = options;
  const state: Prefs = { ...prefs };
  const change = () => {
    applyPrefs(root, state);
    savePrefs(storage, state);
  };

  const bar = document.createElement('div');
  bar.className = 'tools';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', strings.tools);

  const download = document.createElement('button');
  download.type = 'button';
  download.className = 'download';
  download.textContent = strings.download;
  download.addEventListener('click', () => downloadMarkdown(options.markdown, options.title));

  bar.append(
    download,
    group(strings.theme, THEMES, strings.themes, state.theme, 'theme', (value) => {
      state.theme = value;
      change();
    }),
    group(strings.textSize, SIZES, strings.sizes, state.size, 'size', (value) => {
      state.size = value;
      change();
    }),
  );
  return bar;
}
