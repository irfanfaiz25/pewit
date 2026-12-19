import { useSyncExternalStore } from 'react';

/** When the editor shows Markdown marks (D-099): on the part the cursor is in, or never. */
export type MarkdownMarks = 'editing' | 'never';
export const MARKDOWN_MARKS: readonly MarkdownMarks[] = ['editing', 'never'];

let current: MarkdownMarks = 'editing';
const listeners = new Set<() => void>();

/** The window's current setting; `applyAppearance` keeps it in step with the saved one. */
export function markdownMarks(): MarkdownMarks {
  return current;
}

export function setMarkdownMarks(next: MarkdownMarks | undefined): void {
  const value = next === 'never' ? 'never' : 'editing';
  if (value === current) return;
  current = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The setting, re-rendering when any window changes it. */
export function useMarkdownMarks(): MarkdownMarks {
  return useSyncExternalStore(subscribe, markdownMarks, markdownMarks);
}
