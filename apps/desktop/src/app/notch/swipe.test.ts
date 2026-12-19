import { describe, expect, it } from 'vitest';
import {
  SWIPE_DISTANCE,
  SWIPE_IDLE_MS,
  SWIPE_START,
  scrollsFurther,
  swipeStep,
  type SwipeDirection,
  type SwipeState,
  type WheelInput,
} from './swipe';

const wheel = (over: Partial<WheelInput>): WheelInput => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  inverted: true,
  time: 0,
  scrolls: false,
  ...over,
});

/** Feeds a run of events 10 ms apart; returns the swipe it ended in, if any. */
function run(deltas: number[], over: Partial<WheelInput> = {}, from: SwipeState = SWIPE_START) {
  let state = from;
  let time = Number.isFinite(from.last) ? from.last + 10 : 1000;
  const swipes: SwipeDirection[] = [];
  for (const deltaY of deltas) {
    const step = swipeStep(state, wheel({ deltaY, time, ...over }));
    state = step.state;
    if (step.swipe) swipes.push(step.swipe);
    time += 10;
  }
  return { state, swipes };
}

describe('swipeStep', () => {
  it('reads fingers down as down with natural scrolling, where the delta is negative', () => {
    expect(run([-10, -10, -10, -10]).swipes).toEqual(['down']);
    expect(run([10, 10, 10, 10]).swipes).toEqual(['up']);
  });

  it('reads the delta the other way when natural scrolling is off', () => {
    expect(run([10, 10, 10, 10], { inverted: false }).swipes).toEqual(['down']);
    expect(run([-10, -10, -10, -10], { inverted: false }).swipes).toEqual(['up']);
  });

  it('needs a real distance, not a nudge', () => {
    expect(run([-10, -10]).swipes).toEqual([]);
    expect(run([-(SWIPE_DISTANCE - 1)]).swipes).toEqual([]);
    expect(run([-SWIPE_DISTANCE]).swipes).toEqual(['down']);
  });

  it('counts a swipe once, also while the momentum goes on', () => {
    expect(run(Array.from({ length: 40 }, () => -8)).swipes).toEqual(['down']);
  });

  it('is a new gesture after the fingers rested', () => {
    const first = run([-20, -20]);
    expect(first.swipes).toEqual(['down']);
    const idle = first.state.last + SWIPE_IDLE_MS + 1;
    const second = swipeStep(first.state, wheel({ deltaY: -40, time: idle }));
    expect(second.swipe).toBe('down');
  });

  it('starts counting again when the fingers turn back', () => {
    expect(run([-20, 15, -20]).swipes).toEqual([]);
    expect(run([-20, 40]).swipes).toEqual(['up']);
  });

  it('ignores a sideways or a zero-length move', () => {
    expect(run([-50], { deltaX: 80 }).swipes).toEqual([]);
    expect(run([0, 0, 0]).swipes).toEqual([]);
  });

  it('turns lines and pages into pixels, for a mouse wheel', () => {
    expect(run([-3], { deltaMode: 1 }).swipes).toEqual(['down']);
    expect(run([-1], { deltaMode: 2 }).swipes).toEqual(['down']);
    expect(run([-1], { deltaMode: 1 }).swipes).toEqual([]);
  });

  it('leaves the gesture to a list that can still scroll, until the fingers rest', () => {
    const scrolling = run([10, 10], { scrolls: true });
    expect(scrolling.swipes).toEqual([]);
    // The list reaches its end by momentum: the same gesture must not close the panel.
    const atEnd = run([10, 10, 10, 10, 10], { scrolls: false }, scrolling.state);
    expect(atEnd.swipes).toEqual([]);
    // After a rest, a swipe on the list's end counts.
    const later = swipeStep(
      atEnd.state,
      wheel({ deltaY: 60, time: atEnd.state.last + SWIPE_IDLE_MS + 1 }),
    );
    expect(later.swipe).toBe('up');
  });
});

describe('scrollsFurther', () => {
  function area(scrollTop: number, overflowY = 'auto') {
    const outer = document.createElement('div');
    outer.style.overflowY = overflowY;
    const inner = document.createElement('span');
    outer.append(inner);
    document.body.append(outer);
    Object.defineProperties(outer, {
      scrollHeight: { value: 500, configurable: true },
      clientHeight: { value: 200, configurable: true },
      scrollTop: { value: scrollTop, configurable: true },
    });
    return { outer, inner };
  }

  it('is true when the list can move that way', () => {
    const { inner } = area(0);
    expect(scrollsFurther(inner, 20)).toBe(true); // towards the end
    expect(scrollsFurther(inner, -20)).toBe(false); // already at the start
  });

  it('is false at the end, for a list that does not overflow, and for a page that does not scroll', () => {
    expect(scrollsFurther(area(300).inner, 20)).toBe(false);
    expect(scrollsFurther(area(300).inner, -20)).toBe(true);
    expect(scrollsFurther(area(0, 'visible').inner, 20)).toBe(false);
    expect(scrollsFurther(document.body, 20)).toBe(false);
    expect(scrollsFurther(null, 20)).toBe(false);
  });
});
