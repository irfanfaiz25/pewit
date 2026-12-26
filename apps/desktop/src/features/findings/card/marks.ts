import type { Mark, MarkKind } from '@/lib/ipc/findings';

/** Drawing on the picture of a finding (D-156). Places are fractions of the picture, 0 to 1 from the top left. */

export interface Point {
  x: number;
  y: number;
}

/** Which end or corner is dragged: the first or the second x, and the first or the second y. */
export interface Handle {
  x: 'x1' | 'x2';
  y: 'y1' | 'y2';
}

/** The same limit as in Rust. */
export const MAX_MARKS = 50;
/** One press of an arrow key. */
export const STEP = 0.01;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** An arrow has two ends; a box and a cover have four corners. */
export function handlesOf(mark: Mark): Handle[] {
  if (mark.kind === 'arrow') {
    return [
      { x: 'x1', y: 'y1' },
      { x: 'x2', y: 'y2' },
    ];
  }
  return [
    { x: 'x1', y: 'y1' },
    { x: 'x2', y: 'y1' },
    { x: 'x2', y: 'y2' },
    { x: 'x1', y: 'y2' },
  ];
}

/** The mark moved by that much, as a whole: at an edge it stops, it does not shrink. */
export function moved(mark: Mark, by: Point): Mark {
  const dx = Math.min(1 - Math.max(mark.x1, mark.x2), Math.max(-Math.min(mark.x1, mark.x2), by.x));
  const dy = Math.min(1 - Math.max(mark.y1, mark.y2), Math.max(-Math.min(mark.y1, mark.y2), by.y));
  return { ...mark, x1: mark.x1 + dx, x2: mark.x2 + dx, y1: mark.y1 + dy, y2: mark.y2 + dy };
}

/** The mark with one end or corner put somewhere else. */
export function resized(mark: Mark, handle: Handle, to: Point): Mark {
  return { ...mark, [handle.x]: clamp(to.x), [handle.y]: clamp(to.y) };
}

export function drawn(kind: MarkKind, from: Point, to: Point): Mark {
  return { kind, x1: clamp(from.x), y1: clamp(from.y), x2: clamp(to.x), y2: clamp(to.y) };
}

/** A mark in the middle, for the keyboard. */
export const middleMark = (kind: MarkKind): Mark => ({
  kind,
  x1: 0.35,
  y1: 0.35,
  x2: 0.65,
  y2: 0.65,
});

/** Whether a drag was only a click. `width` and `height` are the picture's size on the screen, in points. */
export function isClick(mark: Mark, width: number, height: number): boolean {
  return Math.hypot((mark.x2 - mark.x1) * width, (mark.y2 - mark.y1) * height) < 6;
}

/** The marks, and the ones to go back to and forward to. */
export interface History {
  past: Mark[][];
  now: Mark[];
  next: Mark[][];
}

export const startHistory = (now: Mark[]): History => ({ past: [], now, next: [] });

export function changed(history: History, marks: Mark[]): History {
  return { past: [...history.past, history.now], now: marks, next: [] };
}

export function undone(history: History): History {
  const last = history.past.at(-1);
  if (!last) return history;
  return { past: history.past.slice(0, -1), now: last, next: [history.now, ...history.next] };
}

export function redone(history: History): History {
  const [first, ...rest] = history.next;
  if (!first) return history;
  return { past: [...history.past, history.now], now: first, next: rest };
}
