import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { ChangeSpec, EditorState, TransactionSpec } from '@codemirror/state';
import { HEADING, ITEM, QUOTED, asText, changedLines, linesOf, widthOf } from './lines';
import { itemEnd, renumber } from './lists';

/**
 * A block has one kind (D-180): making a list item a heading takes its dash away, and "Text" leaves plain text. What the
 * toolbars, the `/` menu, the keys and the handle beside a block do is all here. Pure: a state in, a change out.
 */
export type LineKind = 'text' | 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'task' | 'quote';

const HEADINGS: Readonly<Partial<Record<LineKind, string>>> = { h1: '# ', h2: '## ', h3: '### ' };

/** The kind a line has by its marks; null for a heading of level 4 and up, which no button makes. */
export function kindOfLine(text: string): LineKind | null {
  if (QUOTED.test(text)) return 'quote';
  const item = ITEM.exec(text);
  if (item) return item[4] ? 'task' : /\d/.test(item[2] ?? '') ? 'ordered' : 'bullet';
  const level = HEADING.exec(text)?.[1]?.length;
  if (!level) return 'text';
  return level === 1 ? 'h1' : level === 2 ? 'h2' : level === 3 ? 'h3' : null;
}

/** Takes the marks off a line: of a quote, then of an item, then of a heading. `# 1. Intro` is a heading named "1. Intro". */
export function withoutMarks(text: string): string {
  let rest = text;
  while (QUOTED.test(rest)) rest = rest.replace(QUOTED, '');
  const item = ITEM.exec(rest);
  if (item) rest = (item[1] ?? '') + rest.slice(item[0].length);
  return rest.replace(HEADING, '');
}

/** The mark a line gets. */
const markOf = (kind: LineKind, number: number): string => {
  switch (kind) {
    case 'bullet':
      return '- ';
    case 'ordered':
      return `${number}. `;
    case 'task':
      return '- [ ] ';
    case 'quote':
      return '> ';
    default:
      return HEADINGS[kind] ?? '';
  }
};

/** What was under an item, and where it goes when the item changes: its old and new indent. */
interface Parent {
  own: number;
  content: number;
  now: number;
}

interface Range {
  from: number;
  to: number;
}

const contentAt = (item: RegExpExecArray) => (item[1]?.length ?? 0) + (item[2]?.length ?? 0) + 1;

/** Plain text straight under a list or a quote would still be read as a part of it. */
const needsBlank = (above: string | undefined) =>
  above !== undefined &&
  above.trim() !== '' &&
  (ITEM.test(above) || QUOTED.test(above) || widthOf(above) > 0);

/**
 * Gives the lines that `range` touches one kind. Blank lines between them stay blank, what is indented under an item goes with
 * it, and numbers count again. With `toggle`, lines that all have the kind already become plain text.
 */
export function setLineKind(
  state: EditorState,
  kind: LineKind,
  { range = state.selection.main, toggle = true }: { range?: Range; toggle?: boolean } = {},
): TransactionSpec {
  const first = state.doc.lineAt(range.from).number - 1;
  const last = state.doc.lineAt(range.to).number - 1;
  const before = linesOf(state);
  const lineAt = (index: number) => before[index] ?? '';
  const alone = first === last;
  const filled = before.slice(first, last + 1).filter((text) => alone || text.trim() !== '');
  const off = toggle && filled.length > 0 && filled.every((text) => kindOfLine(text) === kind);
  const target: LineKind = off ? 'text' : kind;

  const after = [...before];
  const end = Math.max(last, ITEM.test(lineAt(last)) ? itemEnd(before, last) : last);
  const parents: Parent[] = [];
  let number = 0;
  let blankBefore = -1;
  for (let index = first; index <= end; index += 1) {
    const text = lineAt(index);
    const chosen = index <= last && (alone || text.trim() !== '');
    if (!chosen) {
      // A blank line inside a quote keeps it in one piece.
      if (index <= last && target === 'quote') after[index] = '>';
      if (index <= last && off && kind === 'quote') after[index] = '';
      if (!text.trim()) continue;
    }
    const width = widthOf(text);
    while ((parents[parents.length - 1]?.own ?? -1) >= width) parents.pop();
    const parent = parents[parents.length - 1];
    const indent = parent ? Math.max(parent.now, parent.now + width - parent.content) : width;
    const pad = indent === width ? text.slice(0, width) : ' '.repeat(indent);
    const item = ITEM.exec(text);
    if (!chosen) {
      after[index] = pad + text.slice(width);
      if (item)
        parents.push({
          own: width,
          content: contentAt(item),
          now: indent + contentAt(item) - width,
        });
      continue;
    }
    if (kindOfLine(text) === target && target !== 'ordered') {
      after[index] = pad + text.slice(width);
      if (item)
        parents.push({
          own: width,
          content: contentAt(item),
          now: indent + contentAt(item) - width,
        });
      continue;
    }
    // Only the mark of the quote goes when a quote is switched off: `> - a` was a list in a quote.
    const words = off && kind === 'quote' ? text.replace(QUOTED, '') : withoutMarks(text);
    number += 1;
    // A list inside the first one counts from 1.
    const mark = markOf(target, width > widthOf(before[first] ?? '') ? 1 : number);
    const flat = target === 'quote' || HEADINGS[target] !== undefined;
    const start = flat ? '' : pad;
    after[index] = start + mark + (off && kind === 'quote' ? words : words.trimStart());
    if (target === 'text' && index === first && needsBlank(before[index - 1]) && words !== text) {
      blankBefore = index;
    }
    if (item) {
      const list =
        target === 'bullet' || target === 'task' ? 2 : target === 'ordered' ? mark.length : 0;
      parents.push({ own: width, content: contentAt(item), now: start.length + list });
    }
  }
  renumber(after, first, end);
  // The rest of a list that was cut in two counts from 1: any other number would not start a list under text.
  if (end + 1 < after.length && !ITEM.test(after[end] ?? '') && ITEM.test(after[end + 1] ?? '')) {
    renumber(after, end + 1, end + 1, 1);
  }
  if (blankBefore >= 0) after[blankBefore] = `\n${after[blankBefore] ?? ''}`;
  return behindMarks(state, changedLines(before, after));
}

/**
 * Changes at the start of lines, with the cursor after what was put there. Without it a cursor at the very start stays before
 * the new mark, and what is typed next lands in front of it (`Judul## `).
 */
function behindMarks(state: EditorState, changes: ChangeSpec): TransactionSpec {
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1) };
}

/** A fence longer than any run of backticks in the code. */
function fenceFor(code: string): string {
  const longest = Math.max(0, ...[...code.matchAll(/`{3,}/g)].map((run) => run[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

/**
 * Puts the lines `range` touches in a code block. One line loses the marks of its kind; several are taken as they are, since they
 * are code already.
 */
export function makeCodeBlock(
  state: EditorState,
  range: Range = state.selection.main,
): TransactionSpec {
  const first = state.doc.lineAt(range.from);
  const last = state.doc.lineAt(range.to);
  const alone = first.number === last.number;
  const pad = alone ? first.text.slice(0, widthOf(first.text)) : '';
  const words = alone ? withoutMarks(first.text).trimStart() : first.text;
  const marks = first.text.length - words.length;
  const fence = fenceFor(state.sliceDoc(first.from, last.to));
  const head = `${pad}${fence}\n${pad}`;
  const place = (pos: number) => first.from + head.length + Math.max(0, pos - first.from - marks);
  return {
    changes: [
      { from: first.from, to: first.from + marks, insert: asText(head) },
      { from: last.to, insert: asText(`\n${pad}${fence}`) },
    ],
    selection: {
      anchor: place(state.selection.main.anchor),
      head: place(state.selection.main.head),
    },
  };
}

/** The lines of the fenced code around `pos`, in a quote or a list too. */
function fencedAt(state: EditorState, pos: number) {
  const { doc } = state;
  const tree = ensureSyntaxTree(state, doc.lineAt(pos).to, 100) ?? syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (
      let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side);
      node;
      node = node.parent
    ) {
      if (node.name !== 'FencedCode') continue;
      const open = doc.lineAt(node.from);
      const end = doc.lineAt(node.to);
      const fences = node.getChildren('CodeMark');
      return { open, close: fences.length > 1 && end.number > open.number ? end : null, end };
    }
  }
  return null;
}

export type BlockKind = LineKind | 'codeBlock';

/**
 * Makes the lines of `range` (the selection) one kind of block: every kind to every other one. With `toggle`, a kind they already
 * have is taken off. Code that becomes something else loses its fences first.
 */
export function turnInto(
  state: EditorState,
  kind: BlockKind,
  { range = state.selection.main, toggle = true }: { range?: Range; toggle?: boolean } = {},
): TransactionSpec {
  const code = fencedAt(state, range.from);
  if (!code) {
    return kind === 'codeBlock'
      ? makeCodeBlock(state, range)
      : setLineKind(state, kind, { range, toggle });
  }
  if (kind === 'codeBlock' && !toggle) return {};
  const { open, close, end } = code;
  const from = Math.min(open.to + 1, state.doc.length);
  const to = close ? Math.max(close.from - 1, from) : end.to;
  const plain = state.update({
    changes: [{ from: open.from, to: from }, ...(close ? [{ from: to, to: close.to }] : [])],
  });
  if (kind === 'codeBlock' || kind === 'text') {
    return { changes: plain.changes, selection: plain.newSelection };
  }
  const words = { from: open.from, to: open.from + (to - from) };
  const turned = plain.state.update(
    setLineKind(plain.state, kind, { range: words, toggle: false }),
  );
  return { changes: plain.changes.compose(turned.changes), selection: turned.newSelection };
}
