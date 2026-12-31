import { describe, expect, it } from 'vitest';
import { aPicture } from '@/test/findings';
import {
  broughtBack,
  movedTo,
  picturesToKeep,
  picturesToSave,
  recordedOf,
  show,
  startPictures,
  withStored,
  without,
  type Pictures,
} from './pictures';

const stored = (...ids: string[]) => ids.map((id) => aPicture({ id }));
const ids = (list: readonly { id: string }[]) => list.map((one) => one.id).join('');
const start = (...names: string[]) => startPictures(stored(...names));

describe('the pictures of a card', () => {
  it('starts with the first, and shows only one it has', () => {
    const now = start('a', 'b');
    expect(now.shown).toBe('a');
    expect(show(now, 'b').shown).toBe('b');
    expect(show(now, 'x')).toBe(now);
    expect(startPictures([]).shown).toBeNull();
  });

  it('moves one to a place, and nowhere outside', () => {
    const now = start('a', 'b', 'c');
    expect(ids(movedTo(now, 'a', 2).list)).toBe('bca');
    expect(ids(movedTo(now, 'c', 0).list)).toBe('cab');
    expect(movedTo(now, 'a', -1)).toBe(now);
    expect(movedTo(now, 'a', 3)).toBe(now);
  });

  it('shows the neighbour of one that was removed, and brings it back where it was', () => {
    const now = show(start('a', 'b', 'c'), 'b');
    const less = without(now, 'b');
    expect([ids(less.list), less.shown]).toEqual(['ac', 'c']);
    expect(ids(picturesToSave(less))).toBe('ac');
    expect(ids(picturesToKeep(less))).toBe('abc');
    expect([ids(broughtBack(less).list), broughtBack(less).gone]).toEqual(['abc', []]);
    // Only the last one can be brought back.
    const two = without(less, 'c');
    expect([two.shown, ids(picturesToKeep(two)), two.gone]).toEqual(['a', 'ac', ['b', 'c']]);
    const none = without(two, 'a');
    expect([none.shown, none.list]).toEqual([null, []]);
  });

  it('takes the new file of a recording to the picture it has, with its marks', () => {
    const recording = { version: 'a.mp4', ms: 3000, bytes: 9 };
    const mark = { kind: 'box' as const, x1: 0, y1: 0, x2: 1, y2: 1 };
    const [a, b] = [aPicture({ id: 'a', marks: [mark] }), aPicture({ id: 'b' })];
    const now = show(startPictures([a, b]), 'b');
    const after = withStored(now, [{ ...a, marks: [], original: 'new.jpg', recording }, b]);
    expect(after.shown).toBe('a');
    expect(after.list[0]).toMatchObject({ original: 'new.jpg', recording });
    expect(after.list[0]?.history.now).toEqual([mark]);
    expect(recordedOf(after.list)?.id).toBe('a');
    // Removed again: nothing else comes on show.
    const less = withStored(show(after, 'b'), [{ ...a, original: 'new.jpg' }, b]);
    expect([less.shown, recordedOf(less.list)]).toEqual(['b', null]);
  });

  it('takes over what is new, but not what was removed here', () => {
    const now: Pictures = without(start('a', 'b'), 'a');
    const more = withStored(now, stored('a', 'b', 'c'));
    expect([ids(more.list), more.shown, more.removed?.picture.id]).toEqual(['bc', 'c', 'a']);
    const room = withStored(now, stored('b', 'c'));
    expect([ids(room.list), room.removed]).toEqual(['bc', null]);
  });
});
