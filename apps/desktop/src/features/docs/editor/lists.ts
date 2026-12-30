import type { EditorState, TransactionSpec } from '@codemirror/state';
import { ITEM, changedLines, linesOf, widthOf } from './lines';

/** Lists as in Notion on plain Markdown (D-180). Pure: lines or a state in, lines or a change out. */

const at = (lines: readonly string[], index: number) => lines[index] ?? '';

/** The last line that belongs to the item at `index`: what is indented under it, over a blank line too. */
export function itemEnd(lines: readonly string[], index: number): number {
  const own = widthOf(at(lines, index));
  let end = index;
  for (let next = index + 1; next < lines.length; next += 1) {
    const text = at(lines, next);
    if (!text.trim()) continue;
    if (widthOf(text) <= own) break;
    end = next;
  }
  return end;
}

/** A line of a list: an item, or text indented under one. */
const listed = (text: string) => ITEM.test(text) || (widthOf(text) > 0 && text.trim() !== '');

/** Which lines are code between fences, the fences with them. What looks like an item there is none. */
function codeLines(lines: readonly string[], until: number): Set<number> {
  const code = new Set<number>();
  let fence = '';
  for (let index = 0; index <= until; index += 1) {
    const text = at(lines, index).replace(ITEM, '').trim();
    const run = /^(`{3,}|~{3,})/.exec(fence ? at(lines, index).trim() : text)?.[1] ?? '';
    if (fence) {
      code.add(index);
      if (run.startsWith(fence) && run === at(lines, index).trim()) fence = '';
    } else if (run && !(run.startsWith('`') && text.slice(run.length).includes('`'))) {
      // A fence right behind the mark of an item: the item itself still counts.
      if (!ITEM.test(at(lines, index))) code.add(index);
      fence = run;
    }
  }
  return code;
}

/**
 * Counts the numbered items around the lines `from` to `to` again, in place. Lists that a blank line keeps apart are left
 * alone. The list goes on from the number it starts with, or from `first`. A list inside it that starts at the lines, or right
 * after them, is a new one and starts at 1; any other keeps the number it starts with.
 */
export function renumber(lines: string[], from: number, to: number, first?: number): void {
  let start = from;
  while (start > 0 && listed(at(lines, start - 1))) start -= 1;
  let end = to;
  while (end < lines.length - 1 && listed(at(lines, end + 1))) end += 1;
  const code = codeLines(lines, end);
  const edited = widthOf(at(lines, from));
  const counts = new Map<number, number>();
  let fresh = true;
  for (let index = start; index <= end; index += 1) {
    const text = at(lines, index);
    const item = code.has(index) ? null : ITEM.exec(text);
    if (!item) continue;
    const [, indent = '', mark = ''] = item;
    const width = indent.length;
    for (const deeper of [...counts.keys()]) if (deeper > width) counts.delete(deeper);
    const number = /^(\d+)([.)])$/.exec(mark);
    if (!number) {
      counts.delete(width);
      fresh = false;
      continue;
    }
    const before = counts.get(width);
    const started = Number(number[1]);
    const isNew = index === to + 1 || (index >= from && index <= to && width <= edited);
    const own = fresh ? (first ?? started) : isNew ? 1 : started;
    const next = before === undefined ? own : before + 1;
    fresh = false;
    counts.set(width, next);
    lines[index] = `${indent}${next}${number[2]}${text.slice(width + mark.length)}`;
  }
}

/** The mark of the item after one with this mark. */
export function nextMark(mark: string): string {
  const number = /^(\d+)([.)])$/.exec(mark);
  return number ? `${Number(number[1]) + 1}${number[2]}` : mark;
}

/** How far an item goes in (under the item before it) or out (to its parent). 0 when it cannot. */
function step(lines: readonly string[], index: number, inward: boolean): number {
  const own = widthOf(at(lines, index));
  if (!inward && own === 0) return 0;
  for (let above = index - 1; above >= 0; above -= 1) {
    const text = at(lines, above);
    if (!text.trim()) continue;
    const width = widthOf(text);
    const item = ITEM.exec(text);
    if (item) {
      if (inward && width === own) return (item[2] ?? '').length + 1;
      if (width < own) return inward ? 0 : width - own;
    } else if (width === 0) break;
  }
  return inward ? 0 : -own;
}

/**
 * Moves the items of the selection, with what is under them, one step in or out. Null when the selection does not start in
 * an item; no change when there is nowhere to go.
 */
export function shiftItems(state: EditorState, inward: boolean): TransactionSpec | null {
  const { main } = state.selection;
  const first = state.doc.lineAt(main.from).number - 1;
  const before = linesOf(state);
  if (!ITEM.test(at(before, first))) return null;
  const by = step(before, first, inward);
  if (by === 0) return {};
  const last = itemEnd(before, state.doc.lineAt(main.to).number - 1);
  const after = [...before];
  for (let index = first; index <= last; index += 1) {
    const text = at(before, index);
    if (!text.trim()) continue;
    after[index] = by > 0 ? ' '.repeat(by) + text : text.slice(Math.min(-by, widthOf(text)));
  }
  renumber(after, first, last);
  const changes = state.changes(changedLines(before, after));
  return { changes, selection: state.selection.map(changes, 1) };
}
