/**
 * The arc of a day (Phase 20D): ticks on a half circle from the left end to the right one, for a time that has a beginning
 * and an end. Names stand outside it, the marker (the lapwing) walks inside it, and there is room for words in the middle.
 * Pure functions; `TickArc` puts them on the screen. Everything is in px of the drawing, which is not scaled.
 */

/** The box of the drawing. */
export const ARC_WIDTH = 600;
export const ARC_HEIGHT = 274;
/** The middle of the circle; the ends of the arc are at this height. */
export const ARC_CENTRE = { x: ARC_WIDTH / 2, y: 252 } as const;
/** Radius where a tick starts and ends, how far a mark sticks out, and where the names begin. */
const INNER = 180;
const OUTER = 196;
const MARK_OUTER = 204;
const NAMES = 212;
/** The marker: how large it is and how far from the middle it walks. */
export const MARKER_SIZE = 40;
const MARKER_RADIUS = 156;
/** The words in the middle: the box they may fill, standing on the line between the ends. */
export const MIDDLE = { width: 190, height: 84 } as const;
/** A tick this close to a mark (minutes) is left out, so the mark is read as one. */
const CLEAR = 5;

export interface ArcRange {
  /** Minutes at the left and the right end. */
  from: number;
  to: number;
  /** Minutes from one tick to the next. */
  step: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** How far along the arc a time is, 0 at the left end and 1 at the right one. Outside its hours it waits at an end. */
export function arcShare(range: ArcRange, at: number): number {
  const share = (at - range.from) / (range.to - range.from);
  return Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;
}

/** The direction from the middle at a share of the arc; `y` grows downwards, as on the screen. */
function direction(share: number): { x: number; y: number } {
  const angle = Math.PI * (1 - share);
  return { x: Math.cos(angle), y: -Math.sin(angle) };
}

function spoke(share: number, inner: number, outer: number): string {
  const { x, y } = direction(share);
  const point = (radius: number) =>
    `${round(ARC_CENTRE.x + radius * x)} ${round(ARC_CENTRE.y + radius * y)}`;
  return `M${point(inner)}L${point(outer)}`;
}

/** The ticks at the whole steps of the range that `keep` takes, without those a mark stands on. */
export function arcTicks(
  range: ArcRange,
  marks: readonly number[],
  keep: (at: number) => boolean,
): string {
  let path = '';
  for (let at = Math.ceil(range.from / range.step) * range.step; at <= range.to; at += range.step) {
    if (keep(at) && !marks.some((mark) => Math.abs(mark - at) < CLEAR)) {
      path += spoke(arcShare(range, at), INNER, OUTER);
    }
  }
  return path;
}

/** The longer tick of a mark. */
export function arcMark(range: ArcRange, at: number): string {
  return spoke(arcShare(range, at), INNER, MARK_OUTER);
}

/**
 * Where the name of a mark stands, as a point and how much of the name's own size to move it by: the side of the name
 * that looks at the arc touches it, wherever on the arc that is and however long the name.
 */
export function namePlace(range: ArcRange, at: number) {
  const { x, y } = direction(arcShare(range, at));
  return {
    left: round(ARC_CENTRE.x + NAMES * x),
    top: round(ARC_CENTRE.y + NAMES * y),
    shiftX: round((x - 1) / 2),
    shiftY: round((y - 1) / 2),
  };
}

/** The box a name of this size fills. */
export function nameBox(range: ArcRange, at: number, size: { width: number; height: number }): Box {
  const place = namePlace(range, at);
  return {
    left: place.left + place.shiftX * size.width,
    top: place.top + place.shiftY * size.height,
    ...size,
  };
}

/** The box of the marker at a time. */
export function markerBox(range: ArcRange, at: number): Box {
  const { x, y } = direction(arcShare(range, at));
  return {
    left: round(ARC_CENTRE.x + MARKER_RADIUS * x - MARKER_SIZE / 2),
    top: round(ARC_CENTRE.y + MARKER_RADIUS * y - MARKER_SIZE / 2),
    width: MARKER_SIZE,
    height: MARKER_SIZE,
  };
}

/** The box of the words in the middle. */
export const middleBox: Box = {
  left: ARC_CENTRE.x - MIDDLE.width / 2,
  top: ARC_CENTRE.y - MIDDLE.height,
  ...MIDDLE,
};
