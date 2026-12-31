import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { Command } from '@codemirror/view';
import { kindOfLine, turnInto, type LineKind } from './blockKinds';
import { allMarked, toggleMarks, type InlineMark } from './inlineMarks';
import { HEADING, QUOTED } from './lines';

/**
 * Formatting for the markdown editor (D-070, D-099): bold, italic, strikethrough, inline code, a
 * link, headings, quotes, code blocks, a divider, and bullet, numbered and task lists (the kinds of a block are in
 * `blockKinds.ts`). Each works on
 * the Markdown text itself (notes and docs stay plain Markdown) and toggles, so pressing it again
 * takes the format off. The functions are pure: state in, change out. `commands.ts` names them.
 */

/** Wraps each selection in `mark`, or unwraps it when it is already wrapped. With nothing selected the cursor goes between. */
function wrap(state: EditorState, mark: string): TransactionSpec {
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

/**
 * Turns bold, italic, strikethrough or inline code on or off. Words that are selected get marks on each line
 * (`inlineMarks.ts`); code has no line but its own, so it is one pair.
 */
export function toggleInline(state: EditorState, mark: InlineMark | '`'): TransactionSpec {
  const nothing = state.selection.ranges.every((range) => range.empty);
  return mark === '`' || nothing ? wrap(state, mark) : toggleMarks(state, mark);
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

/** Makes the selected lines a list of one kind, or plain lines when they all already are (`turnInto`). */
export const toggleList = (state: EditorState, kind: ListKind): TransactionSpec =>
  turnInto(state, kind);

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

/** The heading level of a line's text, 0 for none. */
export function headingLevel(text: string): number {
  return HEADING.exec(text)?.[1]?.length ?? 0;
}

const LEVELS: readonly LineKind[] = ['text', 'h1', 'h2', 'h3'];

/** Makes the selected lines headings of `level` (1 to 3), or plain text with 0 or when they all already are. */
export const setHeading = (state: EditorState, level: number): TransactionSpec =>
  turnInto(state, LEVELS[level] ?? 'text');

/** Quotes the selected lines with `> `, or unquotes them when they all already are quoted. */
export const toggleQuote = (state: EditorState): TransactionSpec => turnInto(state, 'quote');

/**
 * Puts the selected lines in a fenced code block, or takes the fences away when the cursor is in
 * one. On an empty line it makes an empty block with the cursor inside.
 */
export const toggleCodeBlock = (state: EditorState): TransactionSpec =>
  turnInto(state, 'codeBlock');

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

/** True when the cursor is in text of this style, or when all that is selected has it. */
export const isMarked = (state: EditorState, mark: InlineMark, name: string): boolean =>
  state.selection.main.empty ? insideNode(state, name) : allMarked(state, mark);

/** True when every non-blank selected line is a list of `kind`. */
export function isList(state: EditorState, kind: ListKind): boolean {
  const lines = selectedLines(state).filter(
    (line, _i, all) => all.length === 1 || line.text.trim(),
  );
  return lines.length > 0 && lines.every((line) => kindOfLine(line.text) === kind);
}

/** True when every non-blank selected line is quoted. */
export function isQuote(state: EditorState): boolean {
  const lines = selectedLines(state).filter(
    (line, _i, all) => all.length === 1 || line.text.trim(),
  );
  return lines.length > 0 && lines.every((line) => QUOTED.test(line.text));
}

/** True when the cursor's line is plain text, with the mark of no kind. */
export const isText = (state: EditorState): boolean =>
  kindOfLine(state.doc.lineAt(state.selection.main.head).text) === 'text' &&
  !insideNode(state, 'FencedCode');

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

/** Marks mean nothing in a block of code, so there they would only spoil it. */
const inline = (mark: InlineMark) =>
  command((state) =>
    state.selection.main.empty && insideNode(state, 'FencedCode') ? {} : toggleInline(state, mark),
  );

export const toggleBold = inline('**');
export const toggleItalic = inline('_');
export const toggleStrike = inline('~~');
/** Code on one line; over several lines a block, since one pair of marks cannot span them. */
export const toggleCode = command((state) => {
  const { from, to } = state.selection.main;
  return state.sliceDoc(from, to).includes('\n')
    ? toggleCodeBlock(state)
    : insideNode(state, 'FencedCode')
      ? {}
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
