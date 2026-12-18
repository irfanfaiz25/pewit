import { renderer } from './markdownIt';

/**
 * Ticking a task from the reading view (Phase 13F): which line of the markdown each rendered box comes from, and
 * the edit that ticks it. Pure, so the reading view and its tests agree on exactly what a click changes.
 */

/** Where a rendered task box comes from. */
export interface TaskSource {
  /** The line of the task in the markdown, from 0. */
  line: number;
  /** Inside a quote: shown, but not ticked from the reading view (a quote is someone else's words). */
  quoted: boolean;
}

/** The box the renderer puts in front of a task (`markdownIt.ts`, `taskLists`). */
const BOX = '<input type="checkbox"';

/**
 * Every task box the reading view shows, in the order it shows them, with the line each comes from. It parses with
 * the same renderer as the page, so the n-th box on the page is the n-th entry here. A `[ ]` in a code block is not
 * a task and is never listed.
 */
export function taskSources(text: string): TaskSource[] {
  const tokens = renderer.parse(text, {});
  const found: TaskSource[] = [];
  let quotes = 0;
  tokens.forEach((token, index) => {
    if (token.type === 'blockquote_open') quotes += 1;
    else if (token.type === 'blockquote_close') quotes -= 1;
    if (token.type !== 'inline') return;
    const first = token.children?.[0];
    if (first?.type !== 'html_inline' || !first.content.startsWith(BOX)) return;
    const paragraph = tokens[index - 1];
    found.push({ line: paragraph?.map?.[0] ?? token.map?.[0] ?? 0, quoted: quotes > 0 });
  });
  return found;
}

/** `- [ ] text`, `* [x] text`, `1. [X] text` (the same shapes the editor ticks). */
const TASK_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/;

/**
 * The text with the task on `line` ticked or unticked, or null when that line is not a task (the file changed in
 * the meantime). Only the one character inside the brackets changes; line endings, CRLF included, are kept.
 */
export function toggleTaskLine(text: string, line: number): string | null {
  // The separators are kept as their own parts: even indexes are lines, odd ones their endings.
  const parts = text.split(/(\r\n|\n|\r)/);
  const at = line * 2;
  const current = parts[at];
  if (current === undefined) return null;
  const match = TASK_LINE.exec(current);
  if (!match) return null;
  const box = (match[1]?.length ?? 0) + 1;
  const next = match[2] === ' ' ? 'x' : ' ';
  parts[at] = current.slice(0, box) + next + current.slice(box + 1);
  return parts.join('');
}

/** Whether the task on `line` is ticked; null when the line is not a task. */
export function isTicked(text: string, line: number): boolean | null {
  const current = text.split(/\r\n|\n|\r/)[line];
  const match = current === undefined ? null : TASK_LINE.exec(current);
  return match ? match[2] !== ' ' : null;
}
