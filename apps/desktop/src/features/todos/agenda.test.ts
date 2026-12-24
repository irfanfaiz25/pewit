import { describe, expect, it } from 'vitest';
import type { Todo } from '@/lib/ipc/data';
import { layoutOf, nowIndex, whenOf } from './agenda';

const now = { date: '2026-12-16', time: '14:20' };
const todo = (
  dueDate: string | null,
  dueTime: string | null = null,
  doneAt: number | null = null,
) => ({ dueDate, dueTime, doneAt }) as Todo;

const late = todo('2026-12-15');
const early = todo('2026-12-16', '09:00');
const coming = todo('2026-12-16', '15:30');
const today = todo('2026-12-16');
const free = todo(null);
const done = todo('2026-12-16', '09:00', 1);

describe('layoutOf', () => {
  it('has the rail only where the order is time, and lines where a column does not fit', () => {
    expect(layoutOf('wide', 'due', 'open')).toBe('agenda');
    expect(layoutOf('wide', 'manual', 'open')).toBe('columns');
    expect(layoutOf('wide', 'due', 'done')).toBe('columns');
    expect(layoutOf('medium', 'due', 'open')).toBe('lines');
  });
});

describe('nowIndex', () => {
  it('stands after what is late, and a todo for today without a time is not late', () => {
    expect(nowIndex([late, early, coming, today, free], 'open', now)).toBe(2);
    expect(nowIndex([today, free], 'today', now)).toBe(0);
  });

  it('stands at the end when all is late, above what is completed', () => {
    expect(nowIndex([late, early, done], 'open', now)).toBe(2);
  });

  it('is not there without anything due by today, or in the other views', () => {
    expect(nowIndex([todo('2026-12-18'), free, done], 'open', now)).toBeNull();
    expect(nowIndex([], 'open', now)).toBeNull();
    expect(nowIndex([late], 'upcoming', now)).toBeNull();
  });
});

describe('whenOf', () => {
  it('says a time today alone, any other day by its name', () => {
    expect(whenOf(coming, now, 'id')).toEqual({ text: '15.30', state: 'timed' });
    expect(whenOf(today, now, 'id')).toEqual({ text: 'Hari ini', state: 'timed' });
    expect(whenOf(late, now, 'id')).toEqual({ text: 'Kemarin', state: 'late' });
    expect(whenOf(free, now, 'id')).toEqual({ text: null, state: 'free' });
  });

  it('says when a completed todo was completed', () => {
    const at = new Date(2026, 11, 16, 12, 5).getTime();
    expect(whenOf(todo('2026-12-01', null, at), now, 'id')).toEqual({
      text: 'Hari ini 12.05',
      state: 'done',
    });
  });
});
