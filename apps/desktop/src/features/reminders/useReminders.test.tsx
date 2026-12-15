import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Reminder } from '@/lib/ipc/data';
import { reminder } from './testing';
import { useReminders } from './useReminders';

function makeApi(initial: Reminder[] = []) {
  return {
    remindersList: vi.fn(() => Promise.resolve(initial)),
    remindersCreate: vi.fn(() => Promise.resolve(reminder())),
    remindersUpdate: vi.fn(() => Promise.resolve(reminder())),
    remindersSnooze: vi.fn(() => Promise.resolve(reminder())),
    remindersDone: vi.fn(() => Promise.resolve(null)),
    remindersDelete: vi.fn(() => Promise.resolve(reminder())),
    remindersRestore: vi.fn(() => Promise.resolve(reminder())),
    remindersQuickAdd: vi.fn(() => Promise.resolve(reminder())),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
}

const asApi = (api: ReturnType<typeof makeApi>) => api as unknown as DataApi;
const target = { kind: 'todo', id: 't1' } as const;
const draft = { date: '2026-12-18', time: '10:00', repeat: 'none', repeatDays: 0 } as const;

async function setup(initial: Reminder[] = []) {
  const api = makeApi(initial);
  const hook = renderHook(() => useReminders(asApi(api)));
  await waitFor(() => expect(api.remindersList).toHaveBeenCalled());
  await waitFor(() => expect(hook.result.current.reminders).toHaveLength(initial.length));
  return { api, ...hook };
}

describe('useReminders', () => {
  it('splits the open reminders into the ones waiting and the next one', async () => {
    const { result } = await setup([
      reminder({ id: 'a', state: 'notified' }),
      reminder({ id: 'b', state: 'scheduled' }),
      reminder({ id: 'c', state: 'scheduled' }),
    ]);
    expect(result.current.waiting.map((r) => r.id)).toEqual(['a']);
    expect(result.current.next?.id).toBe('b');
  });

  it('finds the reminder of a todo or note', async () => {
    const { result } = await setup([reminder({ id: 'a', target })]);
    expect(result.current.forTarget('todo', 't1')?.id).toBe('a');
    expect(result.current.forTarget('note', 't1')).toBeUndefined();
  });

  it('snoozes and finishes through the backend and reloads', async () => {
    const { api, result } = await setup([reminder({ id: 'a', state: 'notified' })]);
    const before = api.remindersList.mock.calls.length;
    act(() => result.current.snooze(result.current.reminders[0] as Reminder, 'one_hour'));
    await waitFor(() => expect(api.remindersSnooze).toHaveBeenCalledWith('a', 'one_hour'));
    act(() => result.current.done(result.current.reminders[0] as Reminder));
    await waitFor(() => expect(api.remindersDone).toHaveBeenCalledWith('a'));
    await waitFor(() => expect(api.remindersList.mock.calls.length).toBeGreaterThan(before));
  });

  it('offers to undo a delete', async () => {
    const { api, result } = await setup([reminder({ id: 'a' })]);
    act(() => result.current.remove(result.current.reminders[0] as Reminder));
    await waitFor(() => expect(result.current.lastDeleted?.id).toBe('a'));
    act(() => result.current.undoDelete());
    await waitFor(() => expect(api.remindersRestore).toHaveBeenCalledWith('a'));
    expect(result.current.lastDeleted).toBeNull();
  });

  describe('saveFor', () => {
    it('creates a reminder for the target when there is none', async () => {
      const { api, result } = await setup();
      api.remindersList.mockResolvedValue([]);
      await act(async () => expect(await result.current.saveFor(target, draft)).toBe(true));
      expect(api.remindersCreate).toHaveBeenCalledWith({ target, ...draft });
    });

    it('updates the reminder when the draft differs, and leaves it alone when it does not', async () => {
      const existing = reminder({ id: 'a', target });
      const { api, result } = await setup([existing]);
      api.remindersList.mockResolvedValue([existing]);
      await act(async () => {
        await result.current.saveFor(target, { ...draft, time: '11:00' });
      });
      expect(api.remindersUpdate).toHaveBeenCalledWith('a', { ...draft, time: '11:00' });

      api.remindersUpdate.mockClear();
      await act(async () => {
        expect(
          await result.current.saveFor(target, {
            date: existing.date,
            time: existing.time,
            repeat: 'none',
            repeatDays: 0,
          }),
        ).toBe(true);
      });
      expect(api.remindersUpdate).not.toHaveBeenCalled();
    });

    it('deletes the reminder when the draft is removed, and does nothing when there was none', async () => {
      const existing = reminder({ id: 'a', target });
      const { api, result } = await setup([existing]);
      api.remindersList.mockResolvedValue([existing]);
      await act(async () => {
        await result.current.saveFor(target, null);
      });
      expect(api.remindersDelete).toHaveBeenCalledWith('a');

      api.remindersDelete.mockClear();
      api.remindersList.mockResolvedValue([]);
      await act(async () => {
        expect(await result.current.saveFor(target, null)).toBe(true);
      });
      expect(api.remindersDelete).not.toHaveBeenCalled();
    });

    it('reports a refusal and says it was not saved', async () => {
      const { api, result } = await setup();
      api.remindersList.mockResolvedValue([]);
      api.remindersCreate.mockRejectedValue({
        code: 'invalid',
        field: 'repeat',
        reason: 'invalid',
      });
      await act(async () => expect(await result.current.saveFor(target, draft)).toBe(false));
      expect(result.current.error).toEqual({ code: 'invalid', field: 'repeat', reason: 'invalid' });
      act(() => result.current.dismissError());
      expect(result.current.error).toBeNull();
    });
  });

  it('saves a quick-add line as a reminder', async () => {
    const { api, result } = await setup();
    await act(async () => {
      expect(await result.current.quickAdd('remind me tomorrow 9am')).toBe(true);
    });
    expect(api.remindersQuickAdd).toHaveBeenCalledWith('remind me tomorrow 9am');
  });
});
