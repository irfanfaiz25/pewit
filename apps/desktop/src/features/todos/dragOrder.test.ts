import { describe, expect, it } from 'vitest';
import { clampOffset, restingOffset, scrollStep, slotAt, stepAside } from './dragOrder';

// Four rows of different heights: 0-40, 40-100, 100-140, 140-180.
const boxes = [
  { top: 0, height: 40 },
  { top: 40, height: 60 },
  { top: 100, height: 40 },
  { top: 140, height: 40 },
];

describe('the geometry of dragging a row', () => {
  it('passes a neighbour once half of it is covered', () => {
    expect(slotAt(boxes, 0, 0)).toBe(0);
    expect(slotAt(boxes, 0, 30)).toBe(0);
    expect(slotAt(boxes, 0, 31)).toBe(1);
    expect(slotAt(boxes, 0, 140)).toBe(3);
    expect(slotAt(boxes, 3, -19)).toBe(3);
    expect(slotAt(boxes, 3, -21)).toBe(2);
    expect(slotAt(boxes, 3, -140)).toBe(0);
  });

  it('moves the ones in between by the height of the dragged row', () => {
    const aside = (from: number, to: number) => boxes.map((_, i) => stepAside(boxes, from, to, i));
    expect(aside(0, 2)).toEqual([0, -40, -40, 0]);
    expect(aside(3, 1)).toEqual([0, 40, 40, 0]);
    expect(aside(1, 1)).toEqual([0, 0, 0, 0]);
  });

  it('rests where the ones it passed make room', () => {
    expect(restingOffset(boxes, 0, 2)).toBe(100);
    expect(restingOffset(boxes, 3, 1)).toBe(-100);
    expect(restingOffset(boxes, 2, 2)).toBeCloseTo(0);
  });

  it('stays inside the list', () => {
    expect(clampOffset(boxes, 1, -500)).toBe(-40);
    expect(clampOffset(boxes, 1, 500)).toBe(80);
    expect(clampOffset(boxes, 1, 12)).toBe(12);
  });

  it('scrolls near an edge, faster the closer it is', () => {
    expect(scrollStep(200, 0, 400)).toBe(0);
    expect(scrollStep(30, 0, 400)).toBeLessThan(0);
    expect(scrollStep(5, 0, 400)).toBeLessThan(scrollStep(30, 0, 400));
    expect(scrollStep(-90, 0, 400)).toBe(-12);
    expect(scrollStep(450, 0, 400)).toBe(12);
  });
});
