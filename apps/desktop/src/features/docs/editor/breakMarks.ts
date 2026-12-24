import { syntaxTree } from '@codemirror/language';
import { EditorSelection, Prec, type EditorState } from '@codemirror/state';
import { keymap, type Command } from '@codemirror/view';
import { insideNode } from './formatting';

/**
 * Enter inside bold, italic, strikethrough or inline code (D-139). Marks only work when both sit
 * on one line, so a plain line break would leave `**word` and `**` as visible stars. The cursor
 * first steps out of the marks (at either end of the span) or closes and reopens them (in its
 * middle); the line break that follows is the editor's usual one.
 */

const SPANS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode']);
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);

interface Span {
  open: { from: number; to: number };
  close: { from: number; to: number };
}

/** The spans around `pos`, inner first. */
function spansAt(state: EditorState, pos: number): Span[] {
  const found = new Map<number, Span>();
  for (const side of [-1, 1] as const) {
    type TreeNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null;
    for (let node: TreeNode = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) {
      if (!SPANS.has(node.name)) continue;
      const marks = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (MARKS.has(child.name)) marks.push({ from: child.from, to: child.to });
      }
      const open = marks[0];
      const close = marks[marks.length - 1];
      if (open && close && open !== close && open.to <= pos && pos <= close.from) {
        found.set(node.from, { open, close });
      }
    }
  }
  return [...found.values()].sort((a, b) => b.open.from - a.open.from);
}

/**
 * The marks typed around a cursor that the parser does not take as a span: nothing between them
 * (`**|**`), or a space before the closing one (`**word |**`).
 */
function looseMarks(state: EditorState, head: number) {
  const line = state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  const after = line.text.slice(head - line.from);
  for (const mark of ['**', '~~']) {
    if (!after.startsWith(mark) || before.split(mark).length % 2 !== 0) continue;
    const words = before.trimEnd();
    if (words.endsWith(mark)) {
      // Nothing was written: the pair goes.
      const from = line.from + words.length - mark.length;
      return { changes: { from, to: head + mark.length, insert: '' }, anchor: from };
    }
    const from = line.from + words.length;
    const insert = mark + before.slice(words.length);
    return { changes: { from, to: head + mark.length, insert }, anchor: from + insert.length };
  }
  return null;
}

/** Moves the cursor (and, if it must, the marks) so that a line break leaves every span whole. */
export const leaveMarks: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (state.readOnly || !main.empty || state.selection.ranges.length > 1) return false;
  if (insideNode(state, 'FencedCode') || insideNode(state, 'Table')) return false;

  let head = main.head;
  let spans = spansAt(state, head);
  if (spans.length === 0) {
    const loose = looseMarks(state, head);
    if (loose) {
      view.dispatch({ changes: loose.changes, selection: EditorSelection.cursor(loose.anchor) });
    }
    return false;
  }
  // Step out of every span the cursor is at an end of, inner first.
  for (const span of spans) {
    if (head === span.close.from) head = span.close.to;
    else if (head === span.open.to) head = span.open.from;
  }
  spans = spans.filter((span) => span.open.to < head && head < span.close.from);
  if (spans.length === 0) {
    view.dispatch({ selection: EditorSelection.cursor(head) });
    return false;
  }
  // In the middle: close before the break and open again after it, with the spaces outside.
  const text = (mark: { from: number; to: number }) => state.sliceDoc(mark.from, mark.to);
  const closers = spans.map((span) => text(span.close)).join('');
  const openers = [...spans]
    .reverse()
    .map((span) => text(span.open))
    .join('');
  const line = state.doc.lineAt(head);
  const from = line.from + line.text.slice(0, head - line.from).trimEnd().length;
  const rest = line.text.slice(head - line.from);
  const to = head + (rest.length - rest.trimStart().length);
  view.dispatch({
    changes: { from, to, insert: closers + openers },
    selection: EditorSelection.cursor(from + closers.length),
  });
  return false;
};

/** Ahead of the Markdown and table keys, and it never handles the key: they still do. */
export const breakMarksKeymap = Prec.highest(
  keymap.of([
    { key: 'Enter', run: leaveMarks },
    { key: 'Shift-Enter', run: leaveMarks },
  ]),
);
