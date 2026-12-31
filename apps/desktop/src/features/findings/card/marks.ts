import type { Mark, MarkKind } from '@/lib/ipc/findings';
import type { ZoomStep } from '@/lib/ipc/zoom';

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

/** The same limits as in Rust. */
export const MAX_MARKS = 50;
export const MAX_NUMBER = 99;
export const MAX_TEXT = 40;
/** One press of an arrow key. */
export const STEP = 0.01;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A number and a text sit at one point, and are as large as the picture makes them (`pins.ts`). */
export const isPin = ({ kind }: Pick<Mark, 'kind'>) => kind === 'number' || kind === 'text';

/** An arrow has two ends; a box and a cover have four corners; a number and a text are only moved. */
export function handlesOf(mark: Mark): Handle[] {
  if (isPin(mark)) return [];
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

const numbersOf = (marks: readonly Mark[]) => marks.flatMap((mark) => mark.number ?? []);

/** The number after the highest one. One that was taken away leaves its place empty until all higher ones are used. */
export function nextNumber(marks: readonly Mark[]): number {
  const used = new Set(numbersOf(marks));
  const next = Math.max(0, ...used) + 1;
  if (next <= MAX_NUMBER) return next;
  return Array.from({ length: MAX_NUMBER }, (_, at) => at + 1).find((one) => !used.has(one)) ?? 1;
}

export const numberMark = (marks: readonly Mark[], { x, y }: Point): Mark => ({
  ...drawn('number', { x, y }, { x, y }),
  number: nextNumber(marks),
});

/** The marks with their numbers counted from 1 again, in the order they have now. The same list when they are. */
export function countedAgain(marks: Mark[]): Mark[] {
  const order = marks
    .filter((mark) => mark.kind === 'number')
    .sort((one, other) => (one.number ?? 0) - (other.number ?? 0));
  if (order.every((mark, at) => mark.number === at + 1)) return marks;
  return marks.map((mark) =>
    mark.kind === 'number' ? { ...mark, number: order.indexOf(mark) + 1 } : mark,
  );
}

/** A text that is being written: a new one at a point, or one that is there already. */
export interface Writing {
  /** Its place in the list; `null` for a new one. */
  index: number | null;
  at: Point;
  text: string;
}

/** As much as a text on a picture holds. */
export const shortText = (text: string) => [...text].slice(0, MAX_TEXT).join('');

/** The marks once a text is written. One left empty is none. The same list when nothing changed. */
export function written(marks: Mark[], { index, at, text }: Writing): Mark[] {
  const words = shortText(text.trim().replace(/\s+/g, ' ')).trim();
  if (index === null) {
    return words && marks.length < MAX_MARKS
      ? [...marks, { ...drawn('text', at, at), text: words }]
      : marks;
  }
  if (!words) return marks.filter((_, other) => other !== index);
  if (marks[index]?.text === words) return marks;
  return marks.map((mark, other) => (other === index ? { ...mark, text: words } : mark));
}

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

/** What was done in the viewer (D-206). It and the card both do this, so they have the same marks and the same way back. */
export function stepped(history: History, step: ZoomStep): History {
  if (step.kind === 'marks') return changed(history, step.marks);
  return step.kind === 'undo' ? undone(history) : redone(history);
}
