import { describe, expect, it } from 'vitest';
import { edgeTicks, edgeWalk, nearestShare } from './edge';

const notch = { width: 300, height: 100, radius: 20, topRadius: 0, ear: 12 };
const floating = { ...notch, topRadius: 20, ear: 0 };

describe('the edge of the black shape', () => {
  it('goes down the left side, along the bottom and up the right side', () => {
    const walk = edgeWalk(notch);
    // It starts under the ear, where the side of the notch is straight.
    expect(walk.at(0)).toEqual({ x: 0, y: 12, inX: 1, inY: 0 });
    expect(walk.at(walk.length / 2)).toMatchObject({ x: 150, y: 100, inX: 0, inY: -1 });
    expect(walk.at(walk.length)).toMatchObject({ x: 300, y: 12, inX: -1 });
  });

  it('keeps every tick at one distance from the corner’s own centre', () => {
    const walk = edgeWalk(notch);
    const point = walk.at(68 + 10 * Math.PI * 0.5);
    expect(Math.hypot(point.x - 20, point.y - 80)).toBeCloseTo(20);
    expect(Math.hypot(point.inX, point.inY)).toBeCloseTo(1);
  });

  it('follows the round top of a floating island too', () => {
    const walk = edgeWalk(floating);
    expect(walk.at(0).x).toBeCloseTo(20);
    expect(walk.at(0).y).toBeCloseTo(0);
    expect(walk.length).toBeGreaterThan(edgeWalk(notch).length);
  });

  it('draws ticks as one path, and finds the share under the pointer', () => {
    const walk = edgeWalk(notch);
    const path = edgeTicks(walk, 50, 10, 30, { inset: 3, length: 6 });
    expect(path.match(/M/g)).toHaveLength(20);
    expect(nearestShare(walk, 150, 110)).toBeCloseTo(0.5, 1);
    expect(nearestShare(walk, -5, 0)).toBe(0);
  });
});
