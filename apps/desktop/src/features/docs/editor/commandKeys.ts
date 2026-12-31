/**
 * The shortcut of each editor command (D-099): the CodeMirror binding, how a Mac writes it, and
 * how `aria-keyshortcuts` says it. Plain data with no editor code, so Settings can list the keys
 * without loading the editor.
 */
export type CommandId =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'link'
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'quote'
  | 'codeBlock'
  | 'divider'
  | 'table'
  | 'secret';

export interface CommandKey {
  key: string;
  keys: string;
  aria: string;
}

export const COMMAND_KEYS: Readonly<Partial<Record<CommandId, CommandKey>>> = {
  bold: { key: 'Mod-b', keys: '⌘B', aria: 'Meta+B' },
  italic: { key: 'Mod-i', keys: '⌘I', aria: 'Meta+I' },
  strike: { key: 'Mod-Shift-x', keys: '⇧⌘X', aria: 'Meta+Shift+X' },
  code: { key: 'Mod-e', keys: '⌘E', aria: 'Meta+E' },
  link: { key: 'Mod-k', keys: '⌘K', aria: 'Meta+K' },
  text: { key: 'Mod-Alt-0', keys: '⌥⌘0', aria: 'Meta+Alt+0' },
  h1: { key: 'Mod-Alt-1', keys: '⌥⌘1', aria: 'Meta+Alt+1' },
  h2: { key: 'Mod-Alt-2', keys: '⌥⌘2', aria: 'Meta+Alt+2' },
  h3: { key: 'Mod-Alt-3', keys: '⌥⌘3', aria: 'Meta+Alt+3' },
  bullet: { key: 'Mod-Shift-8', keys: '⇧⌘8', aria: 'Meta+Shift+8' },
  ordered: { key: 'Mod-Shift-7', keys: '⇧⌘7', aria: 'Meta+Shift+7' },
  task: { key: 'Mod-Shift-9', keys: '⇧⌘9', aria: 'Meta+Shift+9' },
  quote: { key: 'Mod-Alt-q', keys: '⌥⌘Q', aria: 'Meta+Alt+Q' },
  codeBlock: { key: 'Mod-Alt-c', keys: '⌥⌘C', aria: 'Meta+Alt+C' },
  secret: { key: 'Mod-Shift-h', keys: '⇧⌘H', aria: 'Meta+Shift+H' },
};

/** The written shortcuts of some commands, in order, for a list of keys. */
export function writtenKeys(ids: readonly CommandId[]): string[] {
  return ids.flatMap((id) => {
    const found = COMMAND_KEYS[id];
    return found ? [found.keys] : [];
  });
}
