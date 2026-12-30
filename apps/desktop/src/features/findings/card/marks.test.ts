import { describe, expect, it } from 'vitest';
import type { Mark } from '@/lib/ipc/findings';
import {
  changed,
  countedAgain,
  drawn,
  handlesOf,
  isClick,
  moved,
  nextNumber,
  numberMark,
  redone,
  resized,
  startHistory,
  undone,
  written,
} from './marks';

const box: Mark = { kind: 'box', x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.6 };

describe('marks', () => {
  it('moves as a whole and stops at the edge without shrinking', () => {
    const right = moved(box, { x: 5, y: 0 });
    expect(right.x2).toBeCloseTo(1);
    expect(right.x2 - right.x1).toBeCloseTo(0.2);
    // Drawn from the bottom right to the top left: the same rule.
    const back = moved({ ...box, x1: 0.4, x2: 0.2 }, { x: -5, y: -5 });
    expect(back.x2).toBeCloseTo(0);
    expect(back.x1).toBeCloseTo(0.2);
    expect(back.y1).toBeCloseTo(0);
  });

  it('resizes one corner and stays inside the picture', () => {
    expect(resized(box, { x: 'x2', y: 'y1' }, { x: 1.4, y: -1 })).toEqual({
      ...box,
      x2: 1,
      y1: 0,
    });
  });

  it('has two ends on an arrow and four corners on the others', () => {
    expect(handlesOf({ ...box, kind: 'arrow' })).toHaveLength(2);
    expect(handlesOf(box)).toHaveLength(4);
    expect(handlesOf({ ...box, kind: 'cover' })).toHaveLength(4);
  });

  it('tells a click from a drag by what the hand did, not by the size of the picture', () => {
    const small = drawn('box', { x: 0.5, y: 0.5 }, { x: 0.51, y: 0.5 });
    expect(isClick(small, 300, 200)).toBe(true);
    expect(isClick(small, 3000, 2000)).toBe(false);
  });

  it('goes back and forward, and a new change drops what was undone', () => {
    const one = changed(startHistory([]), [box]);
    const two = changed(one, [box, box]);
    expect(undone(two).now).toEqual([box]);
    expect(undone(undone(undone(two))).now).toEqual([]);
    expect(redone(undone(two)).now).toEqual([box, box]);
    const other = changed(undone(two), []);
    expect(redone(other)).toBe(other);
  });

  const numbers = (...list: number[]): Mark[] =>
    list.map((number) => ({ ...numberMark([], { x: 0.5, y: 0.5 }), number }));

  it('gives the next number by itself, and never one twice', () => {
    expect(nextNumber([box])).toBe(1);
    expect(nextNumber([box, ...numbers(1, 2)])).toBe(3);
    // 2 was taken away: the others keep their numbers, and a new one goes on after them.
    expect(nextNumber(numbers(1, 3))).toBe(4);
    expect(nextNumber(numbers(1, 2, 99))).toBe(3);
  });

  it('counts again only when asked, in the order they have', () => {
    const marks = [box, ...numbers(7, 2, 4)];
    expect(countedAgain(marks).map((mark) => mark.number)).toEqual([undefined, 3, 1, 2]);
    const right = [box, ...numbers(2, 1)];
    expect(countedAgain(right)).toBe(right);
    expect(countedAgain([box])).toEqual([box]);
  });

  it('writes a text, changes it, and takes away an empty one', () => {
    const at = { x: 0.25, y: 0.5 };
    const one = written([box], { index: null, at, text: '  two\n words ' });
    expect(one[1]).toEqual({
      kind: 'text',
      x1: 0.25,
      y1: 0.5,
      x2: 0.25,
      y2: 0.5,
      text: 'two words',
    });
    expect(written(one, { index: null, at, text: ' ' })).toBe(one);
    expect(written(one, { index: 1, at, text: 'two words ' })).toBe(one);
    expect(written(one, { index: 1, at, text: 'other' })[1]?.text).toBe('other');
    expect(written(one, { index: 1, at, text: '' })).toEqual([box]);
    // As many letters as Rust counts, an emoji as one.
    const long = written([], { index: null, at, text: '👍'.repeat(41) });
    expect([...(long[0]?.text ?? '')]).toHaveLength(40);
    const full = Array.from({ length: 50 }, () => box);
    expect(written(full, { index: null, at, text: 'more' })).toBe(full);
  });
});
