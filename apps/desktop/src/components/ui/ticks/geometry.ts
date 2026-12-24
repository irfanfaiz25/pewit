/**
 * The drawing of the Detak ticks (D-148): one quantity is a run of equal ticks, and the lit ones say how
 * much. Every shape is one SVG path string, so a dial of a hundred ticks is two or three nodes in the page
 * and not a hundred. Pure functions; the components in this folder put them on the screen.
 */

/** Ticks of one ring of a dial, in the dial's own units (the dial is `DIAL` wide and high). */
export interface RingShape {
  /** How many ticks go around. */
  count: number;
  /** Split into this many equal groups with a small gap between them (7 days of 6 ticks). */
  groups?: number;
  /** Radius where a tick starts and where it ends. */
  inner: number;
  outer: number;
}

/** The side of a dial's drawing box. Its centre is `DIAL / 2`. */
export const DIAL = 200;
/** Degrees left empty between two groups of a ring. */
const GROUP_GAP = 2.2;

const round = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, least: number, most: number) =>
  Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : least;

/**
 * How many of `count` ticks a `share` (0 to 1) lights. Any use lights at least one tick, and all of them are
 * lit only when the share is really full, so the picture never says "none" or "all" when it is not so.
 */
export function litCount(count: number, share: number): number {
  const part = clamp(share, 0, 1);
  if (count <= 0 || part === 0) return 0;
  if (part === 1) return count;
  return clamp(Math.round(count * part), 1, Math.max(1, count - 1));
}

/** Upright ticks from index `from` up to (not including) `to`, `step` apart; the first is at `step / 2`. */
export function rowPath(from: number, to: number, step: number, top: number, bottom: number) {
  let path = '';
  for (let index = Math.max(0, from); index < to; index += 1) {
    path += `M${round((index + 0.5) * step)} ${top}V${bottom}`;
  }
  return path;
}

/** The angle (radians, 0 at 12 o'clock, clockwise) of the middle of a ring's tick. */
export function tickAngle(ring: RingShape, index: number): number {
  const groups = ring.groups && ring.groups > 1 ? ring.groups : 0;
  const perGroup = groups ? ring.count / groups : ring.count;
  const gaps = groups ? (Math.floor(index / perGroup) + 0.5) * GROUP_GAP : 0;
  const span = 360 - groups * GROUP_GAP;
  return ((((index + 0.5) / ring.count) * span + gaps) * Math.PI) / 180;
}

function spoke(angle: number, inner: number, outer: number): string {
  const middle = DIAL / 2;
  const [x, y] = [Math.sin(angle), -Math.cos(angle)];
  return `M${round(middle + inner * x)} ${round(middle + inner * y)}L${round(middle + outer * x)} ${round(middle + outer * y)}`;
}

/** The ticks of a ring from index `from` up to (not including) `to`. */
export function ringPath(ring: RingShape, from = 0, to = ring.count): string {
  let path = '';
  for (let index = Math.max(0, from); index < Math.min(to, ring.count); index += 1) {
    path += spoke(tickAngle(ring, index), ring.inner, ring.outer);
  }
  return path;
}

/** One longer tick at `at` (0 to 1) of the way around: where the clock is. */
export function markerPath(ring: RingShape, at: number): string {
  return spoke(clamp(at, 0, 1) * 2 * Math.PI, ring.inner - 3, ring.outer + 4);
}
