import { describe, expect, it } from 'vitest';
import {
  ARC_CENTRE,
  ARC_HEIGHT,
  ARC_WIDTH,
  arcMark,
  arcShare,
  arcTicks,
  markerBox,
  middleBox,
  nameBox,
  type Box,
} from './arc';

const range = { from: 240, to: 1200, step: 10 };
const count = (path: string) => (path.match(/M/g) ?? []).length;

const meet = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/** The largest a name is drawn: "Maghrib" over its time, at 12 px. */
const NAME = { width: 58, height: 32 };

/**
 * Subuh, Dzuhur, Ashar, Maghrib and Isya in the places and seasons that are the furthest apart (Sabang, Merauke, Rote and
 * Bandung, in June and December), with the shortest evening there is.
 */
const DAYS = [
  [252, 714, 920, 1094, 1165],
  [305, 765, 972, 1137, 1212],
  [245, 690, 893, 1062, 1138],
  [284, 720, 922, 1064, 1133],
  [278, 715, 918, 1068, 1143],
];

describe('the arc of a day', () => {
  it('goes from the left end over the top to the right one', () => {
    expect(arcShare(range, 240)).toBe(0);
    expect(arcShare(range, 720)).toBe(0.5);
    expect(arcShare(range, 1200)).toBe(1);
    const [left, top, right] = [240, 720, 1200].map((at) => markerBox(range, at));
    const middle = (box?: Box) => (box ? box.left + box.width / 2 : NaN);
    expect(middle(left)).toBeLessThan(middle(top));
    expect(middle(top)).toBeCloseTo(ARC_CENTRE.x);
    expect(middle(right)).toBeGreaterThan(middle(top));
    expect(top?.top).toBeLessThan(left?.top ?? 0);
  });

  it('waits at an end outside its hours, and never breaks on a range that is none', () => {
    expect(arcShare(range, 0)).toBe(0);
    expect(arcShare(range, 1439)).toBe(1);
    expect(arcShare({ from: 5, to: 5, step: 10 }, 5)).toBe(0);
  });

  it('has a tick at every whole step, but not where a mark stands', () => {
    expect(count(arcTicks(range, [], () => true))).toBe(97);
    expect(count(arcTicks(range, [500, 703], () => true))).toBe(95);
    expect(count(arcTicks(range, [], (at) => at <= 340))).toBe(11);
    expect(count(arcTicks({ ...range, from: 243 }, [], () => true))).toBe(96);
    expect(count(arcMark(range, 500))).toBe(1);
  });

  it('keeps names off each other, off the edges, the marker and the middle, at every minute', () => {
    for (const day of DAYS) {
      const hours = { from: (day[0] ?? 0) - 20, to: (day[4] ?? 0) + 20, step: 10 };
      const names = day.map((at) => nameBox(hours, at, NAME));
      for (const [index, name] of names.entries()) {
        expect(name.left).toBeGreaterThanOrEqual(0);
        expect(name.top).toBeGreaterThanOrEqual(0);
        expect(name.left + name.width).toBeLessThanOrEqual(ARC_WIDTH);
        expect(name.top + name.height).toBeLessThanOrEqual(ARC_HEIGHT);
        for (const other of names.slice(index + 1)) expect(meet(name, other)).toBe(false);
      }
      for (let minute = 0; minute < 1440; minute += 1) {
        const marker = markerBox(hours, minute);
        expect(meet(marker, middleBox), `the middle at ${minute}`).toBe(false);
        expect(
          names.some((name) => meet(marker, name)),
          `a name at ${minute}`,
        ).toBe(false);
        expect(marker.top + marker.height).toBeLessThanOrEqual(ARC_HEIGHT);
      }
    }
  });
});
