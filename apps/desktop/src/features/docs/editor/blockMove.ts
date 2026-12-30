import { isolateHistory } from '@codemirror/commands';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { Command } from '@codemirror/view';
import { codeBlockAt } from './codeBlocks';
import { HEADING, ITEM, asText, linesOf, widthOf } from './lines';
import { itemEnd, renumber } from './lists';

/** The first and last line of a block, counted from 0. */
export interface Block {
  from: number;
  to: number;
}

const FENCE = /^\s*(`{3,}|~{3,})/;
/** A line that stands alone: it is not a part of the paragraph, quote or table beside it. */
const single = (text: string) =>
  !text.trim() || ITEM.test(text) || FENCE.test(text) || HEADING.test(text);

/** The block at `pos`: an item with what is under it, a code block, a heading, or a paragraph, quote or table. */
export function blockAt(state: EditorState, pos: number): Block | null {
  const code = codeBlockAt(state, pos);
  if (code) return { from: code.open - 1, to: (code.close ?? code.last) - 1 };
  const lines = linesOf(state);
  const line = state.doc.lineAt(pos).number - 1;
  const text = lines[line] ?? '';
  if (!text.trim()) return null;
  if (ITEM.test(text)) return { from: line, to: itemEnd(lines, line) };
  if (single(text)) return { from: line, to: line };
  let from = line;
  while (from > 0 && !single(lines[from - 1] ?? '')) from -= 1;
  let to = line;
  while (to < lines.length - 1 && !single(lines[to + 1] ?? '')) to += 1;
  return { from, to };
}

/** The offsets of a block in the text. */
export const spanOf = (state: EditorState, block: Block) => ({
  from: state.doc.line(block.from + 1).from,
  to: state.doc.line(block.to + 1).to,
});

/** Replaces only what differs between the text and `lines`. */
function replaceText(
  state: EditorState,
  lines: readonly string[],
  anchor: number,
): TransactionSpec {
  const before = state.doc.toString();
  const after = lines.join('\n');
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head += 1;
  let tail = 0;
  while (
    tail < most - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  return {
    changes: {
      from: head,
      to: before.length - tail,
      insert: asText(after.slice(head, after.length - tail)),
    },
    selection: { anchor: Math.min(anchor, after.length) },
    scrollIntoView: true,
    userEvent: 'move',
    annotations: isolateHistory.of('full'),
  };
}

const blank = (text: string | undefined) => text !== undefined && !text.trim();

/**
 * Puts a block before the line `target` (counted in the text as it is). An item goes between items as it is; anything else keeps
 * a blank line around it, or Markdown would make it one with its neighbour. Null when it is there already.
 */
export function moveBlock(
  state: EditorState,
  block: Block,
  target: number,
  { indent }: { indent?: number } = {},
): TransactionSpec | null {
  if (target >= block.from && target <= block.to + 1) return null;
  const lines = linesOf(state);
  // Let go in another list, or out of one, an item takes the indent of where it lands.
  const own = lines[block.from] ?? '';
  const shift = indent === undefined || !ITEM.test(own) ? 0 : indent - widthOf(own);
  const taken = lines
    .slice(block.from, block.to + 1)
    .map((text) =>
      shift < 0 ? text.slice(Math.min(-shift, widthOf(text))) : text && ' '.repeat(shift) + text,
    );
  const rest = [...lines.slice(0, block.from), ...lines.slice(block.to + 1)];
  const item = ITEM.test(taken[0] ?? '');
  let at = target > block.to ? target - taken.length : target;

  // One of the two blank lines that were around it goes with it.
  if (!item && blank(rest[block.from]) && (block.from === 0 || blank(rest[block.from - 1]))) {
    rest.splice(block.from, 1);
    if (at > block.from) at -= 1;
  }
  const above = rest[at - 1] ?? '';
  const below = rest[at] ?? '';
  const inList = (text: string) => ITEM.test(text) || widthOf(text) > 0;
  const apartAbove = above.trim() !== '' && !(item && inList(above));
  const apartBelow = below.trim() !== '' && !(item && inList(below));
  rest.splice(at, 0, ...(apartAbove ? [''] : []), ...taken, ...(apartBelow ? [''] : []));
  const start = at + (apartAbove ? 1 : 0);
  if (item) {
    // The list goes on from the number it started with, whichever item is first now.
    let top = block.from;
    while (top > 0 && inList(lines[top - 1] ?? '') && !blank(lines[top - 1])) top -= 1;
    const number = Number(/^\s*(\d+)/.exec(lines[top] ?? '')?.[1] ?? 1);
    renumber(rest, start, start + taken.length - 1, number);
  }
  if (!blank(lines[lines.length - 1])) {
    while (rest.length > 1 && blank(rest[rest.length - 1])) rest.pop();
  }

  if (rest.join('\n') === lines.join('\n')) return null;

  // The cursor goes with the block when it was in it.
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const row = line.number - 1 - block.from;
  const inside = row >= 0 && row < taken.length;
  const index = start + (inside ? row : 0);
  const from = rest.slice(0, index).reduce((sum, text) => sum + text.length + 1, 0);
  return replaceText(
    state,
    rest,
    from + (inside ? Math.max(0, Math.min(head - line.from + shift, rest[index]?.length ?? 0)) : 0),
  );
}

/** Moves the block of the cursor over the one above or below it. An item stays under its parent. */
export const moveBlockBy =
  (up: boolean): Command =>
  (view) => {
    const { state } = view;
    const block = blockAt(state, state.selection.main.head);
    if (state.readOnly || !block) return true;
    const lines = linesOf(state);
    let line = up ? block.from - 1 : block.to + 1;
    while (line >= 0 && line < lines.length && blank(lines[line])) line += up ? -1 : 1;
    if (line < 0 || line >= lines.length) return true;
    let next = blockAt(state, state.doc.line(line + 1).from);
    const own = widthOf(lines[block.from] ?? '');
    if (ITEM.test(lines[block.from] ?? '')) {
      // What is above may be deep in the item before this one: that item is the neighbour.
      while (next && next.from > 0 && widthOf(lines[next.from] ?? '') > own) {
        next = blockAt(state, state.doc.line(next.from).from) ?? null;
      }
      if (!next || (ITEM.test(lines[next.from] ?? '') && widthOf(lines[next.from] ?? '') < own)) {
        return true;
      }
    }
    const spec = next && moveBlock(state, block, up ? next.from : next.to + 1);
    if (spec) view.dispatch(spec);
    return true;
  };

/** The block once more, right under it. */
export function copyBlock(state: EditorState, block: Block): TransactionSpec {
  const { from, to } = spanOf(state, block);
  const text = state.sliceDoc(from, to);
  const gap = ITEM.test(text) || HEADING.test(text) ? '\n' : '\n\n';
  return {
    changes: { from: to, insert: asText(gap + text) },
    selection: { anchor: to + gap.length },
    scrollIntoView: true,
    userEvent: 'input.copy',
    annotations: isolateHistory.of('full'),
  };
}

/** Takes a block away, with its line and one of the blank lines around it. */
export function removeBlock(state: EditorState, block: Block): TransactionSpec {
  const lines = linesOf(state);
  const rest = [...lines.slice(0, block.from), ...lines.slice(block.to + 1)];
  if (blank(rest[block.from]) && (block.from === 0 || blank(rest[block.from - 1]))) {
    rest.splice(block.from, 1);
  }
  if (ITEM.test(lines[block.from] ?? '') && block.from < rest.length) {
    const number = Number(/^\s*(\d+)/.exec(lines[block.from] ?? '')?.[1] ?? 1);
    renumber(rest, block.from, block.from, number);
  }
  const anchor = rest.slice(0, block.from).reduce((sum, text) => sum + text.length + 1, 0);
  return { ...replaceText(state, rest, anchor), userEvent: 'delete' };
}
