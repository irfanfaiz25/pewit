import { describe, expect, it } from 'vitest';
import type { Todo } from '@/lib/ipc/data';
import { TODO_SORTS, filterTodos, sortKey, sortTodos } from './sort';

function todo(id: string, fields: Partial<Todo> = {}): Todo {
  return {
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
    position: 0,
    createdAt: 0,
    updatedAt: 0,
    ...fields,
  };
}

const ids = (todos: Todo[]) => todos.map((item) => item.id);

describe('sortTodos', () => {
  it('keeps the given order for the manual sort', () => {
    const list = [todo('b'), todo('a')];
    expect(ids(sortTodos(list, 'manual', 'en'))).toEqual(['b', 'a']);
  });

  it('puts starred todos first and keeps the order among equals', () => {
    const list = [todo('a'), todo('b', { starred: true }), todo('c'), todo('d', { starred: true })];
    expect(ids(sortTodos(list, 'starred', 'en'))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('sorts A to Z the way people read: case, accents and numbers', () => {
    const list = [
      todo('1', { title: 'task 10' }),
      todo('2', { title: 'Écrire' }),
      todo('3', { title: 'task 2' }),
      todo('4', { title: 'apple' }),
    ];
    expect(ids(sortTodos(list, 'alphabetical', 'en'))).toEqual(['4', '2', '3', '1']);
  });

  it('sorts by due date and time, with no time after the timed ones and no date last', () => {
    const list = [
      todo('none'),
      todo('later', { dueDate: '2026-12-20' }),
      todo('soon-untimed', { dueDate: '2026-12-17' }),
      todo('soon-9', { dueDate: '2026-12-17', dueTime: '09:00' }),
      todo('soon-8', { dueDate: '2026-12-17', dueTime: '08:00' }),
    ];
    expect(ids(sortTodos(list, 'due', 'en'))).toEqual([
      'soon-8',
      'soon-9',
      'soon-untimed',
      'later',
      'none',
    ]);
  });

  it('puts the newest first and keeps completed todos at the bottom', () => {
    const list = [
      todo('old', { createdAt: 1 }),
      todo('done-new', { createdAt: 9, doneAt: 5 }),
      todo('new', { createdAt: 3 }),
    ];
    expect(ids(sortTodos(list, 'created', 'en'))).toEqual(['new', 'old', 'done-new']);
  });

  it('does not change the list it was given', () => {
    const list = [todo('b', { title: 'b' }), todo('a', { title: 'a' })];
    sortTodos(list, 'alphabetical', 'en');
    expect(ids(list)).toEqual(['b', 'a']);
  });
});

describe('filterTodos and sortKey', () => {
  it('keeps only the starred todos when asked', () => {
    const list = [todo('a', { starred: true }), todo('b')];
    expect(ids(filterTodos(list, true))).toEqual(['a']);
    expect(ids(filterTodos(list, false))).toEqual(['a', 'b']);
  });

  it('remembers one sort per Space and view', () => {
    expect(sortKey('space-1', 'today')).toBe('space-1/today');
  });
});

describe('5,000 todos (the performance budget, 10J)', () => {
  const many = Array.from({ length: 5_000 }, (_, n) =>
    todo(`t${n}`, {
      title: `Task ${(n * 7919) % 5_000}`,
      starred: n % 11 === 0,
      dueDate: n % 3 === 0 ? `2026-12-${String(10 + (n % 20)).padStart(2, '0')}` : null,
      createdAt: n,
      doneAt: n % 9 === 0 ? 1 : null,
    }),
  );

  it('sorts and filters within a frame budget', () => {
    // A generous bound for a shared test runner; the measured numbers are in PERFORMANCE.md.
    const budgetMs = 100;
    for (const sort of TODO_SORTS) {
      const started = performance.now();
      const sorted = sortTodos(many, sort, 'en');
      const took = performance.now() - started;
      expect(sorted).toHaveLength(5_000);
      expect(took, `${sort} took ${took.toFixed(1)} ms`).toBeLessThan(budgetMs);
    }
    const started = performance.now();
    expect(filterTodos(many, true).length).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(budgetMs);
  });

  it('keeps the completed ones below the open ones in every sort but the manual one', () => {
    // The manual order is the database's, which already puts them last.
    for (const sort of TODO_SORTS.filter((item) => item !== 'manual')) {
      const sorted = sortTodos(many, sort, 'en');
      const firstDone = sorted.findIndex((item) => item.doneAt !== null);
      expect(sorted.slice(firstDone).every((item) => item.doneAt !== null)).toBe(true);
    }
  });
});
