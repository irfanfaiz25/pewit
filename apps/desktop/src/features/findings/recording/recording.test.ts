import { describe, expect, it } from 'vitest';
import { PILL, SIZE, between, isEnough, moved, pillAt, resized, sizeAt, windowAt } from './area';
import { isWhole, movedEnd, wholeOf } from './cut';
import { clock, lengthOf } from './time';

const SCREEN = { width: 900, height: 600 };
const AREA = { x: 100, y: 100, width: 300, height: 200 };

describe('the area to record', () => {
  it('is what is between two points, in any direction and on the display', () => {
    const area = { x: 10, y: 20, width: 200, height: 100 };
    expect(between({ x: 10, y: 20 }, { x: 210, y: 120 }, SCREEN)).toEqual(area);
    expect(between({ x: 210, y: 120 }, { x: 10, y: 20 }, SCREEN)).toEqual(area);
    expect(between({ x: 800, y: 500 }, { x: 990, y: 700 }, SCREEN)).toEqual({
      ...{ x: 800, y: 500, width: 100, height: 100 },
    });
    expect(isEnough(area)).toBe(true);
    expect(isEnough(between({ x: 10, y: 20 }, { x: 60, y: 300 }, SCREEN))).toBe(false);
  });

  it('can be a window: the first one at that point', () => {
    const all = [AREA, { x: 0, y: 0, width: 900, height: 300 }];
    expect(windowAt(all, { x: 100, y: 100 })).toBe(AREA);
    expect(windowAt(all, { x: 400, y: 100 })).toBe(all[1]);
    expect(windowAt(all, { x: 400, y: 300 })).toBeNull();
  });

  it('tells its size beside the pointer, never off the display', () => {
    expect(sizeAt({ x: 100, y: 100 }, SCREEN)).toEqual({ x: 112, y: 112 });
    expect(sizeAt({ x: 890, y: 590 }, SCREEN)).toEqual({
      ...{ x: 890 - 12 - SIZE.width, y: 590 - 12 - SIZE.height },
    });
  });

  it('stops at the edges, whole when it is moved and never too small when it is resized', () => {
    expect(moved(AREA, { x: -500, y: 900 }, SCREEN)).toEqual({ ...AREA, x: 0, y: 400 });
    expect(resized(AREA, { x: 1, y: 1 }, { x: 5000, y: -5000 }, SCREEN)).toEqual({
      ...AREA,
      ...{ width: 800, height: 64 },
    });
    expect(resized(AREA, { x: -1, y: 0 }, { x: 5000, y: 50 }, SCREEN)).toEqual({
      ...AREA,
      ...{ x: 336, width: 64 },
    });
    expect(resized(AREA, { x: -1, y: -1 }, { x: -500, y: -30 }, SCREEN)).toEqual({
      ...{ x: 0, y: 70, width: 400, height: 230 },
    });
  });

  it('has its pill on the display, under it, above it or inside', () => {
    const at = (area: typeof AREA) => pillAt(area, SCREEN).y;
    expect(at(AREA)).toBe(312);
    expect(at({ ...AREA, y: 380 })).toBe(380 - 12 - PILL.height);
    expect(at({ x: 0, y: 0, width: 900, height: 600 })).toBe(600 - 12 - PILL.height);
    expect(pillAt({ ...AREA, x: 0, width: 64 }, SCREEN).x).toBe(8);
    expect(pillAt({ ...AREA, x: 836, width: 64 }, SCREEN).x).toBe(900 - 8 - PILL.width);
  });

  it('keeps the pill off the hint about the keys', () => {
    const hint = { x: 334, y: 536, width: 232, height: 40 };
    const whole = { x: 0, y: 0, width: 900, height: 600 };
    expect(pillAt(whole, SCREEN, hint).y).toBe(536 - 12 - PILL.height);
    expect(pillAt(null, SCREEN, hint).y).toBe(536 - 12 - PILL.height);
    expect(pillAt(null, SCREEN).y).toBe(600 - 36 - PILL.height);
    expect(pillAt(AREA, SCREEN, hint)).toEqual(pillAt(AREA, SCREEN));
    // Beside it there is room.
    const small = { x: 0, y: 460, width: 64, height: 70 };
    expect(pillAt(small, SCREEN, { ...hint, x: 600 })).toEqual(pillAt(small, SCREEN));
  });
});

describe('what stays of a recording', () => {
  it('keeps at least a second and never more than there is', () => {
    const whole = wholeOf(5000);
    expect(movedEnd(whole, 5000, 'from', 9000)).toEqual({ fromMs: 4000, toMs: 5000 });
    expect(movedEnd(whole, 5000, 'to', -1)).toEqual({ fromMs: 0, toMs: 1000 });
    expect(movedEnd(whole, 5000, 'from', -400)).toEqual(whole);
    expect(movedEnd(whole, 5000, 'to', 9000)).toEqual(whole);
    // One that is shorter than that stays whole.
    expect(movedEnd(wholeOf(700), 700, 'from', 300)).toEqual(wholeOf(700));
    expect([isWhole(whole, 5000), isWhole({ fromMs: 1, toMs: 5000 }, 5000)]).toEqual([true, false]);
  });

  it('is told in minutes and seconds', () => {
    expect([clock(4999), clock(61_000)]).toEqual(['0:04', '1:01']);
    expect([lengthOf(200), lengthOf(11_600), lengthOf(30_000)]).toEqual(['0:01', '0:12', '0:30']);
  });
});
