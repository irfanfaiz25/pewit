/** The part of a keyboard event that matters for a shortcut. */
export interface KeyInput {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIER_CODES = /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/;

/** The name the native side understands for a physical key, or null for keys that cannot be used. */
function keyName(code: string): string | null {
  if (MODIFIER_CODES.test(code) || code === 'CapsLock' || code === 'Fn' || code === '') return null;
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1] ?? null;
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1] ?? null;
  return code;
}

/**
 * The shortcut a key press describes, such as `Control+Alt+Space`, or null while only modifiers are
 * held. Modifiers always come in the same order so the same shortcut is always the same text.
 */
export function shortcutFromKey(input: KeyInput): string | null {
  const key = keyName(input.code);
  if (!key) return null;
  const parts: string[] = [];
  if (input.ctrlKey) parts.push('Control');
  if (input.altKey) parts.push('Alt');
  if (input.shiftKey) parts.push('Shift');
  if (input.metaKey) parts.push('Command');
  return [...parts, key].join('+');
}

const SYMBOLS: Record<string, string> = {
  Control: '⌃',
  Ctrl: '⌃',
  Alt: '⌥',
  Option: '⌥',
  Shift: '⇧',
  Command: '⌘',
  Cmd: '⌘',
  Super: '⌘',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Enter: '↵',
};

/** `Control+Alt+Space` as it is written on a Mac keyboard: `⌃⌥Space`. */
export function displayShortcut(shortcut: string): string {
  return shortcut
    .split('+')
    .map((part) => SYMBOLS[part] ?? part)
    .join('');
}
