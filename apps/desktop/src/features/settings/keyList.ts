/**
 * Every keyboard shortcut of Pewit, shown in Settings > Shortcuts. The keys are written as they
 * are on a Mac keyboard and need no translation; the group and the action are texts under
 * `settings.keys.<group>.<id>`. Change this list together with the code that handles the keys
 * (and `docs/PRODUCT.md`, which copies it).
 */
export type KeyGroup = 'panel' | 'todos' | 'notes' | 'docs' | 'menus' | 'settings';

export interface KeyRow {
  id: string;
  /** Each entry is one way to do it; they are shown one after the other. */
  keys: string[];
}

export const KEYBOARD_MAP: ReadonlyArray<{ group: KeyGroup; rows: KeyRow[] }> = [
  {
    group: 'panel',
    rows: [
      { id: 'escape', keys: ['Esc'] },
      { id: 'space', keys: ['⌘1 … ⌘9'] },
      { id: 'section', keys: ['←', '→', 'Home', 'End'] },
      { id: 'controls', keys: ['Tab', '⇧Tab'] },
    ],
  },
  {
    group: 'todos',
    rows: [
      { id: 'add', keys: ['↵'] },
      { id: 'save', keys: ['⌘↵'] },
      { id: 'cancel', keys: ['Esc'] },
      { id: 'move', keys: ['⌥↑', '⌥↓'] },
      { id: 'hideDone', keys: ['⌘⇧H'] },
      { id: 'paste', keys: ['↵', 'Esc'] },
      { id: 'steps', keys: ['↵', '⌥↑', '⌥↓', '⌫'] },
      { id: 'link', keys: ['⌘ click'] },
    ],
  },
  {
    group: 'notes',
    rows: [
      { id: 'save', keys: ['⌘↵'] },
      { id: 'popOut', keys: ['⌘⇧P'] },
      { id: 'cancel', keys: ['Esc'] },
      { id: 'format', keys: ['⌘B', '⌘I', '⌘K', '⌘⇧7', '⌘⇧8', '⌘⇧9'] },
      { id: 'link', keys: ['⌘ click'] },
    ],
  },
  {
    group: 'docs',
    rows: [
      { id: 'task', keys: ['⌘↵'] },
      { id: 'format', keys: ['⌘B', '⌘I', '⌘K', '⌘⇧7', '⌘⇧8', '⌘⇧9'] },
      { id: 'link', keys: ['⌘ click'] },
      { id: 'title', keys: ['↵'] },
      { id: 'titleCancel', keys: ['Esc'] },
    ],
  },
  {
    group: 'menus',
    rows: [
      { id: 'move', keys: ['↑', '↓', 'Home', 'End'] },
      { id: 'close', keys: ['Esc'] },
    ],
  },
  {
    group: 'settings',
    rows: [{ id: 'tabs', keys: ['←', '→', 'Home', 'End'] }],
  },
];
