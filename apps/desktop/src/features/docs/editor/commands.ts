import type { EditorState } from '@codemirror/state';
import type { Command, KeyBinding } from '@codemirror/view';
import type { IconName } from '@/components/ui/Icon';
import { COMMAND_KEYS, type CommandId } from './commandKeys';
import { makeSecret } from './secretCommand';
import {
  bulletList,
  codeBlock,
  cursorHeading,
  divider,
  heading,
  insideNode,
  isList,
  isMarked,
  isText,
  isQuote,
  makeLink,
  orderedList,
  quote,
  table,
  taskList,
  toggleBold,
  toggleCode,
  toggleItalic,
  toggleStrike,
} from './formatting';

/**
 * Every formatting command of the editor in one list (D-099). The top toolbar, the floating
 * toolbar, the `/` menu and the keymap all read it, so a command has one name, one icon and one
 * shortcut wherever it shows. Labels are `editor.command.<id>` in the i18n files; shortcuts are in
 * `commandKeys.ts`.
 */

export interface EditorCommand {
  id: CommandId;
  icon: IconName;
  run: Command;
  /** The CodeMirror key binding, if it has one. */
  key?: string;
  /** The shortcut as a Mac shows it (tooltips), and as `aria-keyshortcuts` says it. */
  keys?: string;
  aria?: string;
  /** Whether the format is already on where the cursor is (a pressed button). */
  isActive?: (state: EditorState) => boolean;
}

export type { CommandId };

type Spec = Omit<EditorCommand, 'key' | 'keys' | 'aria'>;

const SPECS: readonly Spec[] = [
  {
    id: 'bold',
    icon: 'bold',
    run: toggleBold,
    isActive: (state) => isMarked(state, '**', 'StrongEmphasis'),
  },
  {
    id: 'italic',
    icon: 'italic',
    run: toggleItalic,
    isActive: (state) => isMarked(state, '_', 'Emphasis'),
  },
  {
    id: 'strike',
    icon: 'strikethrough',
    run: toggleStrike,
    isActive: (state) => isMarked(state, '~~', 'Strikethrough'),
  },
  {
    id: 'code',
    icon: 'code',
    run: toggleCode,
    isActive: (state) => insideNode(state, 'InlineCode'),
  },
  {
    id: 'link',
    icon: 'link',
    run: makeLink,
    isActive: (state) => insideNode(state, 'Link'),
  },
  {
    id: 'text',
    icon: 'text',
    run: heading(0),
    isActive: isText,
  },
  {
    id: 'h1',
    icon: 'heading1',
    run: heading(1),
    isActive: (state) => cursorHeading(state) === 1,
  },
  {
    id: 'h2',
    icon: 'heading2',
    run: heading(2),
    isActive: (state) => cursorHeading(state) === 2,
  },
  {
    id: 'h3',
    icon: 'heading3',
    run: heading(3),
    isActive: (state) => cursorHeading(state) === 3,
  },
  {
    id: 'bullet',
    icon: 'list',
    run: bulletList,
    isActive: (state) => isList(state, 'bullet'),
  },
  {
    id: 'ordered',
    icon: 'listOrdered',
    run: orderedList,
    isActive: (state) => isList(state, 'ordered'),
  },
  {
    id: 'task',
    icon: 'listChecks',
    run: taskList,
    isActive: (state) => isList(state, 'task'),
  },
  {
    id: 'quote',
    icon: 'quote',
    run: quote,
    isActive: isQuote,
  },
  {
    id: 'codeBlock',
    icon: 'codeBlock',
    run: codeBlock,
    isActive: (state) => insideNode(state, 'FencedCode'),
  },
  { id: 'divider', icon: 'divider', run: divider },
  { id: 'table', icon: 'table', run: table, isActive: (state) => insideNode(state, 'Table') },
  // Only in an editor that has secrets (`canMakeSecret`), which brings its key too.
  { id: 'secret', icon: 'eyeOff', run: makeSecret },
];

const LIST: readonly EditorCommand[] = SPECS.map((spec) => ({ ...spec, ...COMMAND_KEYS[spec.id] }));

export const COMMANDS: Readonly<Record<CommandId, EditorCommand>> = Object.fromEntries(
  LIST.map((command) => [command.id, command]),
) as Record<CommandId, EditorCommand>;

/** All commands, in the order the menus show them. */
export const ALL_COMMANDS: readonly EditorCommand[] = LIST;

/** The keys of every command; put before the default keymap (Mod-i is taken there). */
export const formattingKeymap: readonly KeyBinding[] = LIST.flatMap((command) =>
  command.key && command.id !== 'secret'
    ? [{ key: command.key, run: command.run, preventDefault: true }]
    : [],
);
