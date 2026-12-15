import { vi } from 'vitest';
import type { Reminder } from '@/lib/ipc/data';
import type { RemindersState } from './useReminders';

export const reminder = (patch: Partial<Reminder> = {}): Reminder => ({
  id: 'r1',
  target: null,
  title: 'Call vendor',
  spaceId: null,
  date: '2026-12-17',
  time: '09:00',
  repeat: 'none',
  repeatDays: 0,
  dueAt: 0,
  state: 'scheduled',
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

/** A `RemindersState` for component tests; every action is a spy. */
export function fakeReminders(
  reminders: Reminder[] = [],
  overrides: Partial<RemindersState> = {},
): RemindersState {
  return {
    reminders,
    waiting: reminders.filter((item) => item.state === 'notified'),
    next: reminders.find((item) => item.state === 'scheduled') ?? null,
    forTarget: (kind, id) =>
      reminders.find((item) => item.target?.kind === kind && item.target.id === id),
    error: null,
    lastDeleted: null,
    snooze: vi.fn(),
    done: vi.fn(),
    remove: vi.fn(),
    undoDelete: vi.fn(),
    saveFor: vi.fn(() => Promise.resolve(true)),
    quickAdd: vi.fn(() => Promise.resolve(true)),
    dismissError: vi.fn(),
    ...overrides,
  };
}
