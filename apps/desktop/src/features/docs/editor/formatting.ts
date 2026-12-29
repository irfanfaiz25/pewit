import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import type { Command } from '@codemirror/view';

/**
 * Formatting for the markdown editor (D-070, D-099): bold, italic, strikethrough, inline code, a
 * link, headings, quotes, code blocks, a divider, and bullet, numbered and task lists. Each works on
 * the Markdown text itself (notes and docs stay plain Markdown) and toggles, so pressing it again
 * takes the format off. The functions are pure: state in, change out. `commands.ts` names them.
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

/**
 * Changes at the start of lines, with the cursor after what was put there. Without it a cursor at the very start stays before
 * the new mark, and what is typed next lands in front of it (`Judul## `).
 */
function behindMarks(state: EditorState, changes: ChangeSpec): TransactionSpec {
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1) };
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
  return behindMarks(state, changes);
}

type TreeNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;

/** The lines the selection touches, each once, in order. */
function selectedLines(state: EditorState) {
  const numbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let n = state.doc.lineAt(range.from).number; n <= last; n += 1) numbers.add(n);
  }
  return [...numbers].sort((a, b) => a - b).map((n) => state.doc.line(n));
}

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;

/** The heading level of a line's text, 0 for none. */
export function headingLevel(text: string): number {
  return HEADING.exec(text)?.[1]?.length ?? 0;
}

/**
 * Makes the selected lines headings of `level` (1 to 3), or plain text with `level` 0 or when
 * they all already are that level. Any other heading level is replaced.
 */
export function setHeading(state: EditorState, level: number): TransactionSpec {
  const lines = selectedLines(state).filter(
    (line, _i, all) => all.length === 1 || line.text.trim(),
  );
  const same = level > 0 && lines.every((line) => headingLevel(line.text) === level);
  const prefix = level > 0 && !same ? `${'#'.repeat(level)} ` : '';
  return behindMarks(
    state,
    lines.map((line) => {
      const current = HEADING.exec(line.text)?.[0] ?? '';
      return { from: line.from, to: line.from + current.length, insert: prefix };
    }),
  );
}

const QUOTED = /^ {0,3}> ?/;

/** Quotes the selected lines with `> `, or unquotes them when they all already are quoted. */
export function toggleQuote(state: EditorState): TransactionSpec {
  const lines = selectedLines(state);
  const filled = lines.filter((line, _i, all) => all.length === 1 || line.text.trim());
  const quoted = filled.length > 0 && filled.every((line) => QUOTED.test(line.text));
  return behindMarks(
    state,
    lines.flatMap((line): ChangeSpec[] => {
      if (quoted) {
        const mark = QUOTED.exec(line.text)?.[0] ?? '';
        return mark ? [{ from: line.from, to: line.from + mark.length }] : [];
      }
      // A blank line inside the selection keeps the quote in one piece; one of its own is about to be written on.
      const blank = lines.length > 1 && !line.text.trim();
      return [{ from: line.from, insert: blank ? '>' : '> ' }];
    }),
  );
}

/** The fenced code block around `pos`, if there is one. */
function fencedCodeAt(state: EditorState, pos: number) {
  for (
    let node: TreeNode | null = syntaxTree(state).resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (node.name === 'FencedCode') return node;
  }
  return null;
}

const FENCE = '```';

/**
 * Puts the selected lines in a fenced code block, or takes the fences away when the cursor is in
 * one. On an empty line it makes an empty block with the cursor inside.
 */
export function toggleCodeBlock(state: EditorState): TransactionSpec {
  const { main } = state.selection;
  const block = fencedCodeAt(state, main.head);
  if (block) {
    const open = state.doc.lineAt(block.from);
    const close = state.doc.lineAt(block.to);
    const closed = close.number > open.number && /^\s*(`{3,}|~{3,})\s*$/.test(close.text);
    const changes = [{ from: open.from, to: Math.min(open.to + 1, state.doc.length) }];
    if (closed) changes.push({ from: Math.max(close.from - 1, open.to), to: close.to });
    return { changes };
  }
  const first = state.doc.lineAt(main.from);
  const last = state.doc.lineAt(main.to);
  if (first.number === last.number && !first.text.trim()) {
    return {
      changes: { from: first.from, to: first.to, insert: `${FENCE}\n\n${FENCE}` },
      selection: EditorSelection.cursor(first.from + FENCE.length + 1),
    };
  }
  // Everything selected moves down by the line above it, and stays inside.
  const down = FENCE.length + 1;
  return {
    changes: [
      { from: first.from, insert: `${FENCE}\n` },
      { from: last.to, insert: `\n${FENCE}` },
    ],
    selection: EditorSelection.create(
      state.selection.ranges.map((range) =>
        EditorSelection.range(range.anchor + down, range.head + down),
      ),
      state.selection.mainIndex,
    ),
  };
}

/**
 * Puts a divider (`---`) after the cursor's line, with the blank line before it that keeps it from
 * turning the line above into a heading, and the cursor on a new line after it.
 */
export function insertDivider(state: EditorState): TransactionSpec {
  const line = state.doc.lineAt(state.selection.main.head);
  if (!line.text.trim()) {
    const above = line.number > 1 ? state.doc.line(line.number - 1).text.trim() : '';
    const insert = `${above ? '\n' : ''}---\n`;
    return {
      changes: { from: line.from, to: line.to, insert },
      selection: EditorSelection.cursor(line.from + insert.length),
    };
  }
  const insert = '\n\n---\n';
  return {
    changes: { from: line.to, insert },
    selection: EditorSelection.cursor(line.to + insert.length),
  };
}

/** A Markdown table of empty cells: a header row, the delimiter row and `rows` body rows. */
export function tableMarkdown(rows: number, cols: number): string {
  const count = Math.max(1, Math.min(cols, 20));
  const row = `|${Array.from({ length: count }, () => '     ').join('|')}|`;
  const delimiter = `|${Array.from({ length: count }, () => ' --- ').join('|')}|`;
  const body = Array.from({ length: Math.max(0, Math.min(rows, 50)) }, () => row);
  return [row, delimiter, ...body].join('\n');
}

/**
 * Puts an empty table with `rows` body rows and `cols` columns on the cursor's line (when it is
 * empty) or after it, with the blank lines a table needs around it, and the cursor in the first
 * header cell.
 */
export function insertTable(state: EditorState, rows: number, cols: number): TransactionSpec {
  const doc = state.doc;
  const line = doc.lineAt(state.selection.main.head);
  const empty = !line.text.trim();
  const before = empty
    ? line.number > 1 && doc.line(line.number - 1).text.trim()
      ? '\n'
      : ''
    : '\n\n';
  // A line right under a table would be read as one more row.
  const next = line.number < doc.lines ? doc.line(line.number + 1).text.trim() : '';
  const after = next ? '\n' : '';
  const from = empty ? line.from : line.to;
  return {
    changes: { from, to: line.to, insert: `${before}${tableMarkdown(rows, cols)}${after}` },
    selection: EditorSelection.cursor(from + before.length + 2),
  };
}

/** True when the cursor (or the start of the selection) is inside a node called `name`. */
export function insideNode(state: EditorState, name: string): boolean {
  const { head } = state.selection.main;
  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: TreeNode | null = tree.resolveInner(head, side); node; node = node.parent) {
      if (node.name === name) return true;
    }
  }
  return false;
}

/** True when every non-blank selected line is a list of `kind`. */
export function isList(state: EditorState, kind: ListKind): boolean {
  const lines = selectedLines(state).filter(
    (line, _i, all) => all.length === 1 || line.text.trim(),
  );
  return lines.length > 0 && lines.every((line) => OF_KIND[kind].test(line.text));
}

/** True when every non-blank selected line is quoted. */
export function isQuote(state: EditorState): boolean {
  const lines = selectedLines(state).filter(
    (line, _i, all) => all.length === 1 || line.text.trim(),
  );
  return lines.length > 0 && lines.every((line) => QUOTED.test(line.text));
}

/** The heading level of the cursor's line. */
export function cursorHeading(state: EditorState): number {
  return headingLevel(state.doc.lineAt(state.selection.main.head).text);
}

export function command(spec: (state: EditorState) => TransactionSpec): Command {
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
export const toggleStrike = command((state) => toggleInline(state, '~~'));
/** Code on one line; over several lines a block, since one pair of marks cannot span them. */
export const toggleCode = command((state) => {
  const { from, to } = state.selection.main;
  return state.sliceDoc(from, to).includes('\n')
    ? toggleCodeBlock(state)
    : toggleInline(state, '`');
});
export const makeLink = command(insertLink);
export const bulletList = command((state) => toggleList(state, 'bullet'));
export const orderedList = command((state) => toggleList(state, 'ordered'));
export const taskList = command((state) => toggleList(state, 'task'));
export const heading = (level: number) => command((state) => setHeading(state, level));
export const quote = command(toggleQuote);
export const codeBlock = command(toggleCodeBlock);
export const divider = command(insertDivider);
export const table = command((state) => insertTable(state, 2, 3));
