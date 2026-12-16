import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { Command, KeyBinding } from '@codemirror/view';

/**
 * Formatting for the markdown editor (D-070): bold, italic, a link, and bullet, numbered and task
 * lists. Each works on the Markdown text itself (notes and docs stay plain Markdown) and toggles,
 * so pressing it again takes the format off. The functions are pure: state in, change out.
 */

/** Wraps each selection in `mark` (`**`, `_`), or unwraps it when it is already wrapped. */
export function toggleInline(state: EditorState, mark: string): TransactionSpec {
  const size = mark.length;
  return state.changeByRange((range) => {
    const { from, to } = range;
    const before = state.sliceDoc(Math.max(0, from - size), from);
    const after = state.sliceDoc(to, to + size);
    if (from >= size && before === mark && after === mark) {
      return {
        changes: [
          { from: from - size, to: from },
          { from: to, to: to + size },
        ],
        range: EditorSelection.range(from - size, to - size),
      };
    }
    const text = state.sliceDoc(from, to);
    if (text.length >= size * 2 && text.startsWith(mark) && text.endsWith(mark)) {
      return {
        changes: [
          { from, to: from + size },
          { from: to - size, to },
        ],
        range: EditorSelection.range(from, to - size * 2),
      };
    }
    return {
      changes: [
        { from, insert: mark },
        { from: to, insert: mark },
      ],
      range: EditorSelection.range(from + size, to + size),
    };
  });
}

const LINK_PLACEHOLDER = 'https://';

/**
 * Makes the selection a link, `[text](https://)`, with the address selected to be typed over; with
 * nothing selected, `[](https://)` with the cursor where the text goes.
 */
export function insertLink(state: EditorState): TransactionSpec {
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const insert = `[${text}](${LINK_PLACEHOLDER})`;
    const urlStart = range.from + text.length + 3;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: text
        ? EditorSelection.range(urlStart, urlStart + LINK_PLACEHOLDER.length)
        : EditorSelection.cursor(range.from + 1),
    };
  });
}

export type ListKind = 'bullet' | 'ordered' | 'task';

/** Any list marker at the start of a line, after its indent: `- `, `* `, `1. `, `- [ ] `. */
const MARKER = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d{1,9}[.)]\s+)?/;
const OF_KIND: Record<ListKind, RegExp> = {
  bullet: /^\s*[-*+]\s+(?!\[[ xX]\]\s)/,
  ordered: /^\s*\d{1,9}[.)]\s+/,
  task: /^\s*[-*+]\s+\[[ xX]\]\s+/,
};

/**
 * Makes the lines of the selection a list of one kind, or plain lines when they all already are.
 * Another kind of marker is replaced; indents stay; numbered lines count from 1; blank lines in a
 * selection of several are left alone.
 */
export function toggleList(state: EditorState, kind: ListKind): TransactionSpec {
  const lines = new Map<number, { from: number; text: string }>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number += 1) {
      const line = state.doc.line(number);
      lines.set(number, { from: line.from, text: line.text });
    }
  }
  const touched = [...lines.values()].filter(
    (line, _index, all) => all.length === 1 || line.text.trim() !== '',
  );
  const allOfKind = touched.length > 0 && touched.every((line) => OF_KIND[kind].test(line.text));
  let count = 0;
  const changes = touched.map((line) => {
    const match = MARKER.exec(line.text);
    const indent = match?.[1] ?? '';
    const current = match?.[0] ?? '';
    count += 1;
    const marker = allOfKind
      ? ''
      : kind === 'bullet'
        ? '- '
        : kind === 'task'
          ? '- [ ] '
          : `${count}. `;
    return {
      from: line.from + indent.length,
      to: line.from + current.length,
      insert: marker,
    };
  });
  return { changes };
}

function command(spec: (state: EditorState) => TransactionSpec): Command {
  return (view) => {
    if (view.state.readOnly) return false;
    view.dispatch(
      view.state.update(spec(view.state), { scrollIntoView: true, userEvent: 'input' }),
    );
    return true;
  };
}

export const toggleBold = command((state) => toggleInline(state, '**'));
export const toggleItalic = command((state) => toggleInline(state, '_'));
export const makeLink = command(insertLink);
export const bulletList = command((state) => toggleList(state, 'bullet'));
export const orderedList = command((state) => toggleList(state, 'ordered'));
export const taskList = command((state) => toggleList(state, 'task'));

/** The keys of the formatting commands; put before the default keymap (Mod-i is taken there). */
export const formattingKeymap: readonly KeyBinding[] = [
  { key: 'Mod-b', run: toggleBold },
  { key: 'Mod-i', run: toggleItalic },
  { key: 'Mod-k', run: makeLink },
  { key: 'Mod-Shift-7', run: orderedList },
  { key: 'Mod-Shift-8', run: bulletList },
  { key: 'Mod-Shift-9', run: taskList },
];
