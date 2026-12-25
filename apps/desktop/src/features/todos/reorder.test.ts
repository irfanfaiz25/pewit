import { describe, expect, it } from 'vitest';
import type { Todo } from '@/lib/ipc/data';
import { indexAfter, moveAfter, placesInOrder, reordered } from './reorder';

const item = (id: string): Todo => ({
  id,
  spaceId: 's',
  title: id,
  notes: '',
  doneAt: null,
  dueDate: null,
  dueTime: null,
  upNext: false,
  blocked: false,
  starred: false,
  seriesId: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
});
const list = ['a', 'b', 'c', 'd'].map(item);
const ids = (todos: Todo[]) => todos.map((todo) => todo.id).join('');

describe('moveAfter', () => {
  it('moves up: after the todo before the target place, or first', () => {
    expect(moveAfter(list, 'c', 1)).toBe('a');
    expect(moveAfter(list, 'b', 0)).toBeNull();
  });

  it('moves down: after the todo that is in the target place', () => {
    expect(moveAfter(list, 'a', 1)).toBe('b');
    expect(moveAfter(list, 'a', 3)).toBe('d');
  });

  it('does nothing for the same place, outside the list or an unknown todo', () => {
    expect(moveAfter(list, 'b', 1)).toBeUndefined();
    expect(moveAfter(list, 'a', -1)).toBeUndefined();
    expect(moveAfter(list, 'd', 4)).toBeUndefined();
    expect(moveAfter(list, 'x', 1)).toBeUndefined();
  });

  it('agrees with reordered for every move', () => {
    for (const from of list) {
      for (let to = 0; to < list.length; to += 1) {
        const after = moveAfter(list, from.id, to);
        if (after === undefined) continue;
        expect(reordered(list, from.id, after).findIndex((todo) => todo.id === from.id)).toBe(to);
      }
    }
  });
});

describe('reordered', () => {
  it('places the todo after the given one or first', () => {
    expect(ids(reordered(list, 'd', null))).toBe('dabc');
    expect(ids(reordered(list, 'a', 'c'))).toBe('bcad');
  });

  it('leaves the list alone for an unknown todo', () => {
    expect(reordered(list, 'x', 'a')).toBe(list);
  });
});

describe('indexAfter', () => {
  it('is the way back from moveAfter', () => {
    for (const { id } of list) {
      list.forEach((_, index) => {
        const after = moveAfter(list, id, index);
        if (after !== undefined) expect(indexAfter(list, id, after)).toBe(index);
      });
    }
  });
});

describe('placesInOrder', () => {
  const at = (id: string, position: number, doneAt: number | null = null): Todo => ({
    ...item(id),
    position,
    doneAt,
  });
  const pairs = (todos: Todo[]) => placesInOrder(todos).map((place) => [place.id, place.position]);

  it('shares out the positions they have, and names only what changes', () => {
    expect(pairs([at('c', 30), at('a', 10), at('b', 20)])).toEqual([
      ['c', 10],
      ['a', 20],
      ['b', 30],
    ]);
    expect(pairs([at('a', 10), at('b', 20)])).toEqual([]);
  });

  it('never gives two todos the same position, and leaves completed ones alone', () => {
    expect(pairs([at('a', 5), at('b', 5), at('c', 5), at('done', 1, 100)])).toEqual([
      ['b', 6],
      ['c', 7],
    ]);
  });
});
