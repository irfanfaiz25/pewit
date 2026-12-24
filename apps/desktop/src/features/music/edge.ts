/** The black shape a line follows: its size and its round corners, in px. */
export interface Shape {
  width: number;
  height: number;
  /** The round corners at the bottom, and at the top (a floating island has those; a notch does not). */
  radius: number;
  topRadius: number;
  /** How far from the top the sides start: above that a notch curves outwards into the menu bar. */
  ear: number;
}

/** A place on the shape's edge, and the direction from there into the shape. */
interface EdgePoint {
  x: number;
  y: number;
  inX: number;
  inY: number;
}

export interface EdgeWalk {
  /** The length of the edge in px: down the left side, along the bottom, up the right side. */
  length: number;
  /** The place `distance` px along it. */
  at: (distance: number) => EdgePoint;
}

const HALF_PI = Math.PI / 2;
const round = (value: number) => Math.round(value * 100) / 100;

/** The edge of the shape as one walk, so ticks can stand on it at equal distances, also around the corners. */
export function edgeWalk({ width, height, radius, topRadius, ear }: Shape): EdgeWalk {
  type Part = EdgeWalk;
  const line = (length: number, point: (distance: number) => EdgePoint): Part => ({
    length: Math.max(0, length),
    at: point,
  });
  /** A quarter turn, anticlockwise from `from`, around the centre of a corner. */
  const corner = (r: number, centreX: number, centreY: number, from: number): Part =>
    line(r * HALF_PI, (distance) => {
      const angle = from - (r > 0 ? distance / r : 0);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      return { x: centreX + r * cos, y: centreY + r * sin, inX: -cos, inY: -sin };
    });
  const top = topRadius || ear;
  const side = height - radius - top;
  const parts: Part[] = [
    corner(topRadius, topRadius, topRadius, -HALF_PI),
    line(side, (distance) => ({ x: 0, y: top + distance, inX: 1, inY: 0 })),
    corner(radius, radius, height - radius, Math.PI),
    line(width - 2 * radius, (distance) => ({
      x: radius + distance,
      y: height,
      inX: 0,
      inY: -1,
    })),
    corner(radius, width - radius, height - radius, HALF_PI),
    line(side, (distance) => ({
      x: width,
      y: height - radius - distance,
      inX: -1,
      inY: 0,
    })),
    corner(topRadius, width - topRadius, topRadius, 0),
  ].filter((part) => part.length > 0);
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  return {
    length,
    at: (distance) => {
      let left = Math.min(length, Math.max(0, distance));
      for (const part of parts) {
        if (left <= part.length) return part.at(left);
        left -= part.length;
      }
      return { x: 0, y: 0, inX: 1, inY: 0 };
    },
  };
}

/** Where a tick starts and how long it is, in px from the edge into the shape. */
export interface TickSize {
  inset: number;
  length: number;
}

/** The ticks from index `from` up to (not including) `to` of `count` ticks along the edge, as one SVG path. */
export function edgeTicks(
  walk: EdgeWalk,
  count: number,
  from: number,
  to: number,
  { inset, length }: TickSize,
): string {
  let path = '';
  for (let index = from; index < to; index += 1) {
    const { x, y, inX, inY } = walk.at(((index + 0.5) / count) * walk.length);
    const end = inset + length;
    path += `M${round(x + inX * inset)} ${round(y + inY * inset)}L${round(x + inX * end)} ${round(y + inY * end)}`;
  }
  return path;
}

/** The place on the edge nearest to a point, as a share of the walk (0 to 1). */
export function nearestShare(walk: EdgeWalk, x: number, y: number, samples = 240): number {
  let best = Infinity;
  let share = 0;
  for (let index = 0; index <= samples; index += 1) {
    const point = walk.at((index / samples) * walk.length);
    const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
    if (distance < best) {
      best = distance;
      share = index / samples;
    }
  }
  return share;
}
