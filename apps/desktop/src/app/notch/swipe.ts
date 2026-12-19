/**
 * Swipes on the notch (D-111): two fingers down over it open the panel, two fingers up over the
 * open panel close it. The detection is pure; `useSwipe` feeds it the page's wheel events.
 */

/** How far the fingers must travel (in px, summed) before it counts as a swipe. */
export const SWIPE_DISTANCE = 36;
/** A pause this long (in ms) ends a gesture; the momentum after the fingers lift stays inside it. */
export const SWIPE_IDLE_MS = 180;
/** Pixels in a line of scroll, for a device that reports lines (a mouse wheel). */
const LINE_PX = 16;
/** Pixels in a page of scroll. */
const PAGE_PX = 400;

export type SwipeDirection = 'down' | 'up';

export interface SwipeState {
  /** Finger travel so far in this gesture; positive is down. */
  total: number;
  /** When the last wheel event came (ms). */
  last: number;
  /** The gesture has already ended in a swipe, or was a scroll: the rest of it is ignored. */
  done: boolean;
}

export const SWIPE_START: SwipeState = { total: 0, last: Number.NEGATIVE_INFINITY, done: false };

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** `WheelEvent.deltaMode`: 0 pixels, 1 lines, 2 pages. */
  deltaMode: number;
  /** The system's natural scrolling is on: the content follows the fingers (the Mac default). */
  inverted: boolean;
  /** When the event came (ms). */
  time: number;
  /** Something under the pointer would still scroll this way, so this is a scroll, not a swipe. */
  scrolls: boolean;
}

/** One wheel event: the next state, and the swipe it completed, if any. */
export function swipeStep(
  state: SwipeState,
  input: WheelInput,
): { state: SwipeState; swipe: SwipeDirection | null } {
  const fresh = input.time - state.last > SWIPE_IDLE_MS;
  const now: SwipeState = fresh
    ? { total: 0, last: input.time, done: false }
    : { ...state, last: input.time };

  // A sideways swipe is not ours (and a pinch or a zoom arrives with no vertical travel).
  if (Math.abs(input.deltaX) > Math.abs(input.deltaY) || input.deltaY === 0) {
    return { state: now, swipe: null };
  }
  // A list under the fingers takes the gesture, and keeps it until the fingers rest: reaching its
  // end by momentum must not close the panel.
  if (input.scrolls) return { state: { ...now, total: 0, done: true }, swipe: null };
  if (now.done) return { state: now, swipe: null };

  const unit = input.deltaMode === 1 ? LINE_PX : input.deltaMode === 2 ? PAGE_PX : 1;
  // With natural scrolling the content follows the fingers, so fingers down is a negative delta.
  const finger = (input.inverted ? -input.deltaY : input.deltaY) * unit;
  // Going back the other way starts the count again.
  const total =
    now.total !== 0 && Math.sign(now.total) !== Math.sign(finger) ? finger : now.total + finger;
  if (Math.abs(total) >= SWIPE_DISTANCE) {
    return { state: { ...now, total, done: true }, swipe: total > 0 ? 'down' : 'up' };
  }
  return { state: { ...now, total }, swipe: null };
}

/**
 * Whether `target` or something around it is a scroll area that can still move in the direction of
 * `deltaY` (a positive delta scrolls towards the end).
 */
export function scrollsFurther(target: EventTarget | null, deltaY: number): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      const atStart = node.scrollTop <= 0;
      const atEnd = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
      if (deltaY < 0 ? !atStart : !atEnd) return true;
    }
    node = node.parentElement;
  }
  return false;
}
