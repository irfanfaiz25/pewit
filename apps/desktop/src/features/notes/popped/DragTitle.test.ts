import { describe, expect, it } from 'vitest';
import { DRAG_THRESHOLD, movedPastThreshold } from './DragTitle';

describe('movedPastThreshold', () => {
  it('counts a press as a drag only past 4 points in any direction', () => {
    const start = { x: 100, y: 100 };
    expect(DRAG_THRESHOLD).toBe(4);
    expect(movedPastThreshold(start, { x: 104, y: 100 })).toBe(false);
    expect(movedPastThreshold(start, { x: 102, y: 103 })).toBe(false);
    expect(movedPastThreshold(start, { x: 105, y: 100 })).toBe(true);
    expect(movedPastThreshold(start, { x: 97, y: 96 })).toBe(true);
  });
});
