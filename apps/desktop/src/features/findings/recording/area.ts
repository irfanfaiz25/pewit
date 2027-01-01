import type { Area } from '@/lib/ipc/record';

/** Choosing a part of a display (D-214). Pure; in points from its top left. */

/** Less than this is no area; the same as in Rust. */
export const MIN_SIDE = 64;
/** The size beside the pointer. */
export const SIZE = { width: 104, height: 26 };
/** The pill under the area. */
export const PILL = { width: 420, height: 44, away: 12 };

export interface Size {
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
/** Which edges of it a handle moves. */
export interface Grip {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

const clamp = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(value, Math.max(least, most)));

/** Less than this is a click, not a drag. */
const SLIP = 4;
export const isClick = (from: Point, to: Point) =>
  Math.abs(to.x - from.x) < SLIP && Math.abs(to.y - from.y) < SLIP;

/** The area between two points, of any size: what is seen while it is drawn. */
export function between(a: Point, b: Point, screen: Size): Area {
  const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)].map((x) =>
    Math.round(clamp(x, 0, screen.width)),
  ) as [number, number];
  const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y, b.y)].map((y) =>
    Math.round(clamp(y, 0, screen.height)),
  ) as [number, number];
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether it is large enough to be meant. */
export const isEnough = (area: Area) => area.width >= MIN_SIDE && area.height >= MIN_SIDE;

/** The window at a point; they are from the front to the back. */
export const windowAt = (windows: readonly Area[], { x, y }: Point): Area | null =>
  windows.find(
    (one) => x >= one.x && x < one.x + one.width && y >= one.y && y < one.y + one.height,
  ) ?? null;

/** Where the size stands while the person draws: beside the pointer, on the display. */
export const sizeAt = (to: Point, screen: Size): Point => ({
  x: to.x + 12 + SIZE.width <= screen.width ? to.x + 12 : to.x - 12 - SIZE.width,
  y: to.y + 12 + SIZE.height <= screen.height ? to.y + 12 : to.y - 12 - SIZE.height,
});

/** Moves it as a whole; it stops at the edge of the display. */
export const moved = (area: Area, by: Point, screen: Size): Area => ({
  ...area,
  x: Math.round(clamp(area.x + by.x, 0, screen.width - area.width)),
  y: Math.round(clamp(area.y + by.y, 0, screen.height - area.height)),
});

/** Moves one end of a line from `start` to `start + length`. */
function stretched(start: number, length: number, by: number, end: -1 | 0 | 1, most: number) {
  if (end === 0) return [start, length] as const;
  const stop = start + length;
  if (end === 1)
    return [start, Math.round(clamp(stop + by, start + MIN_SIDE, most)) - start] as const;
  const next = Math.round(clamp(start + by, 0, stop - MIN_SIDE));
  return [next, stop - next] as const;
}

/** Moves the edges a handle holds; the others stay. */
export function resized(area: Area, grip: Grip, by: Point, screen: Size): Area {
  const [x, width] = stretched(area.x, area.width, by.x, grip.x, screen.width);
  const [y, height] = stretched(area.y, area.height, by.y, grip.y, screen.height);
  return { x, y, width, height };
}

/**
 * Where the pill goes: at the bottom while there is no area, and then under the area, above it, or inside at its lower edge, as the bar later (`recording/area.rs`).
 * Never over the `hint` about the keys: then it goes above that.
 */
export function pillAt(area: Area | null, screen: Size, hint: Area | null = null): Point {
  const { width, height, away } = PILL;
  if (!area) {
    const y = (hint ? hint.y : screen.height - 2 * away) - away - height;
    return { x: (screen.width - width) / 2, y };
  }
  const under = area.y + area.height + away;
  const above = area.y - away - height;
  const x = clamp(area.x + (area.width - width) / 2, 8, screen.width - width - 8);
  const y =
    under + height <= screen.height
      ? under
      : above >= 0
        ? above
        : area.y + area.height - away - height;
  const covers =
    hint !== null &&
    x < hint.x + hint.width &&
    hint.x < x + width &&
    y < hint.y + hint.height + away &&
    hint.y < y + height + away;
  return { x, y: covers ? hint.y - away - height : y };
}
