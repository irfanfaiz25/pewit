/**
 * Every keyboard shortcut of Pewit, shown in Settings > Shortcuts. The keys are written as they
 * are on a Mac keyboard and need no translation; the group and the action are texts under
 * `settings.keys.<group>.<id>`. Change this list together with the code that handles the keys
 * (and `docs/PRODUCT.md`, which copies it).
 */
import { writtenKeys, type CommandId } from '@/features/docs/editor/commandKeys';

/** The editor's inline and block formatting keys, from the editor's own list. */
const INLINE: readonly CommandId[] = ['bold', 'italic', 'strike', 'code', 'link'];
const BLOCKS: readonly CommandId[] = [
  'text',
  'h1',
  'h2',
  'h3',
  'ordered',
  'bullet',
  'task',
  'quote',
  'codeBlock',
];

export type KeyGroup = 'panel' | 'todos' | 'notes' | 'docs' | 'findings' | 'menus' | 'settings';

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
      { id: 'new', keys: ['⌘N'] },
      { id: 'cancel', keys: ['Esc'] },
      { id: 'format', keys: writtenKeys(INLINE) },
      { id: 'blocks', keys: writtenKeys(BLOCKS) },
      { id: 'secret', keys: writtenKeys(['secret']) },
      { id: 'indent', keys: ['Tab', '⇧Tab'] },
      { id: 'move', keys: ['⌥⇧↑', '⌥⇧↓'] },
      { id: 'plain', keys: ['⇧⌘V'] },
      { id: 'link', keys: ['⌘ click'] },
    ],
  },
  {
    group: 'docs',
    rows: [
      { id: 'task', keys: ['⌘↵'] },
      { id: 'find', keys: ['⌘F', '⌘G', '⇧⌘G'] },
      { id: 'format', keys: writtenKeys(INLINE) },
      { id: 'blocks', keys: writtenKeys(BLOCKS) },
      { id: 'indent', keys: ['Tab', '⇧Tab'] },
      { id: 'move', keys: ['⌥⇧↑', '⌥⇧↓'] },
      { id: 'plain', keys: ['⇧⌘V'] },
      { id: 'leave', keys: ['Esc', 'Tab'] },
      { id: 'link', keys: ['⌘ click'] },
      { id: 'title', keys: ['↵'] },
      { id: 'titleCancel', keys: ['Esc'] },
    ],
  },
  {
    group: 'findings',
    rows: [
      { id: 'save', keys: ['↵', '⌘↵'] },
      { id: 'leave', keys: ['Esc'] },
      { id: 'urgent', keys: ['⌘U'] },
      { id: 'undo', keys: ['⌘Z', '⇧⌘Z'] },
      { id: 'move', keys: ['←', '→', '↑', '↓'] },
      { id: 'resize', keys: ['⇧←', '⇧→', '⇧↑', '⇧↓'] },
      { id: 'remove', keys: ['⌫'] },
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
    rows: [
      { id: 'search', keys: ['⌘F'] },
      { id: 'tabs', keys: ['↑', '↓', 'Home', 'End'] },
    ],
  },
];
