/**
 * The geometry of dragging a row to another place in its list, as pure rules (U-028). A box is where an item of the
 * list stood when the drag began; nothing here moves it, so a place never flickers between two answers.
 */
export interface Box {
  top: number;
  height: number;
}

/** How close (px) to an edge of the list the pointer makes it scroll, and the most it scrolls in one frame. */
const EDGE = 36;
const MAX_STEP = 12;

/** The place the dragged item takes: it passes a neighbour once it covers half of it. */
export function slotAt(boxes: readonly Box[], from: number, offset: number): number {
  const dragged = boxes[from];
  if (!dragged) return from;
  const top = dragged.top + offset;
  const bottom = top + dragged.height;
  let slot = from;
  boxes.forEach((box, index) => {
    const middle = box.top + box.height / 2;
    if (index > from && bottom > middle) slot = index;
    if (index < from && top < middle) slot = Math.min(slot, index);
  });
  return slot;
}

/** How far the item at `index` steps aside while the dragged one goes from `from` to `to`. */
export function stepAside(boxes: readonly Box[], from: number, to: number, index: number): number {
  const height = boxes[from]?.height ?? 0;
  if (index > from && index <= to) return -height;
  if (index < from && index >= to) return height;
  return 0;
}

/** How far the dragged item itself has moved when it rests at `to`. */
export function restingOffset(boxes: readonly Box[], from: number, to: number): number {
  const passed = to > from ? boxes.slice(from + 1, to + 1) : boxes.slice(to, from);
  const height = passed.reduce((sum, box) => sum + box.height, 0);
  return to > from ? height : -height;
}

/** Keeps the dragged item inside the list. */
export function clampOffset(boxes: readonly Box[], from: number, offset: number): number {
  const [first, dragged, last] = [boxes[0], boxes[from], boxes[boxes.length - 1]];
  if (!first || !dragged || !last) return 0;
  const lowest = last.top + last.height - dragged.height - dragged.top;
  return Math.min(lowest, Math.max(first.top - dragged.top, offset));
}

/** How much the list scrolls in this frame: faster the closer the pointer is to its edge, or past it. */
export function scrollStep(pointer: number, top: number, bottom: number): number {
  const up = Math.min(1, (top + EDGE - pointer) / EDGE);
  const down = Math.min(1, (pointer - bottom + EDGE) / EDGE);
  if (up <= 0 && down <= 0) return 0;
  return up > down ? -Math.ceil(up * MAX_STEP) : Math.ceil(down * MAX_STEP);
}
