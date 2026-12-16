import { describe, expect, it } from 'vitest';
import type { Todo } from '@/lib/ipc/data';
import {
  DONE_VISIBLE_MS,
  currentLocalNow,
  formatDue,
  formatTime,
  localDate,
  localTime,
  nextDueToday,
  visibleTodos,
} from './due';

const NOW = { date: '2026-12-15', time: '10:00' };

function todo(patch: Partial<Todo>): Todo {
  return {
    id: 't',
    spaceId: 's',
    title: 'x',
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
    ...patch,
  };
}

describe('local date and time', () => {
  it('pads to YYYY-MM-DD and HH:MM in local time', () => {
    const date = new Date(2026, 0, 5, 7, 4);
    expect(localDate(date)).toBe('2026-01-05');
    expect(localTime(date)).toBe('07:04');
    expect(currentLocalNow(date)).toEqual({ date: '2026-01-05', time: '07:04' });
  });
});

describe('formatDue', () => {
  it('has no label without a due date', () => {
    expect(formatDue(null, null, NOW, 'en')).toBeNull();
  });

  it('marks an open todo from a past day as overdue', () => {
    expect(formatDue('2026-12-10', null, NOW, 'en')?.overdue).toBe(true);
  });

  it('is overdue today only after the time has passed', () => {
    expect(formatDue('2026-12-15', '09:00', NOW, 'en')?.overdue).toBe(true);
    expect(formatDue('2026-12-15', '18:00', NOW, 'en')?.overdue).toBe(false);
    expect(formatDue('2026-12-15', null, NOW, 'en')?.overdue).toBe(false);
  });

  it('uses the language of the user for words like tomorrow', () => {
    expect(formatDue('2026-12-16', null, NOW, 'en')?.text).toMatch(/tomorrow/i);
    expect(formatDue('2026-12-16', null, NOW, 'id')?.text).toMatch(/besok/i);
  });
});

describe('formatTime', () => {
  it('follows the language', () => {
    expect(formatTime('09:05', 'en')).toMatch(/9:05/);
    expect(formatTime('21:30', 'en')).toMatch(/9:30/);
  });
});

describe('visibleTodos', () => {
  it('keeps open todos and recently completed ones, hides old completed ones', () => {
    const now = 10 * DONE_VISIBLE_MS;
    const open = todo({ id: 'open' });
    const recent = todo({ id: 'recent', doneAt: now - 1000 });
    const old = todo({ id: 'old', doneAt: now - DONE_VISIBLE_MS - 1 });
    expect(visibleTodos([open, recent, old], now).map((item) => item.id)).toEqual([
      'open',
      'recent',
    ]);
  });
});

describe('nextDueToday', () => {
  it('picks the earliest open todo today that has not passed yet', () => {
    const list = [
      todo({ id: 'past', dueDate: '2026-12-15', dueTime: '08:00' }),
      todo({ id: 'late', dueDate: '2026-12-15', dueTime: '17:00' }),
      todo({ id: 'soon', dueDate: '2026-12-15', dueTime: '11:30' }),
      todo({ id: 'done', dueDate: '2026-12-15', dueTime: '10:30', doneAt: 1 }),
      todo({ id: 'tomorrow', dueDate: '2026-12-16', dueTime: '09:00' }),
      todo({ id: 'no-time', dueDate: '2026-12-15' }),
    ];
    expect(nextDueToday(list, NOW)?.id).toBe('soon');
  });

  it('is null when nothing is left today', () => {
    expect(nextDueToday([todo({ dueDate: '2026-12-15', dueTime: '08:00' })], NOW)).toBeNull();
  });
});
