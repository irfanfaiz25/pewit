import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import {
  toUiError,
  type DataApi,
  type Reminder,
  type ReminderTarget,
  type SnoozePreset,
  type TargetKind,
  type UiError,
} from '@/lib/ipc/data';
import { draftOf, sameDraft, type ReminderDraft } from './draft';

export interface RemindersState {
  /** Open reminders (all Spaces and standalone), soonest first. */
  reminders: Reminder[];
  /** The ones that fired and wait for the user. */
  waiting: Reminder[];
  /** The soonest reminder that has not fired yet. */
  next: Reminder | null;
  /** The reminder of a todo, note or doc. */
  forTarget: (kind: TargetKind, id: string) => Reminder | undefined;
  error: UiError | null;
  /** The reminder that was just deleted and can still be brought back. */
  lastDeleted: Reminder | null;
  snooze: (reminder: Reminder, preset: SnoozePreset) => void;
  done: (reminder: Reminder) => void;
  remove: (reminder: Reminder) => void;
  undoDelete: () => void;
  /** Makes the reminder of a todo or note match the draft (`null` = none); true when it does. */
  saveFor: (target: ReminderTarget, draft: ReminderDraft | null) => Promise<boolean>;
  /** Saves a "remind me ..." line as a standalone reminder; true when it was saved. */
  quickAdd: (text: string) => Promise<boolean>;
  dismissError: () => void;
}

/** The open reminders and what can be done to them. Reloads when anything changes anywhere. */
export function useReminders(api: DataApi): RemindersState {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [error, setError] = useState<UiError | null>(null);
  const undo = useUndoOffer<Reminder>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const next = await api.remindersList();
      if (mine === request.current) setReminders(next);
    } catch (failure) {
      if (mine === request.current) setError(toUiError(failure));
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  useReloadOnChange(api, load);

  /** Runs a change; on failure shows the error, and either way reloads the truth. */
  const attempt = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work();
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      } finally {
        void load();
      }
    },
    [load],
  );

  const snooze = useCallback(
    (reminder: Reminder, preset: SnoozePreset) =>
      void attempt(() => api.remindersSnooze(reminder.id, preset)),
    [api, attempt],
  );
  const done = useCallback(
    (reminder: Reminder) => void attempt(() => api.remindersDone(reminder.id)),
    [api, attempt],
  );
  const remove = useCallback(
    (reminder: Reminder) =>
      void attempt(async () => {
        await api.remindersDelete(reminder.id);
        undo.offer(reminder);
      }),
    [api, attempt, undo],
  );
  const undoDelete = useCallback(() => {
    const reminder = undo.offered;
    if (!reminder) return;
    undo.clear();
    void attempt(() => api.remindersRestore(reminder.id));
  }, [api, attempt, undo]);

  const forTarget = useCallback(
    (kind: TargetKind, id: string) =>
      reminders.find((item) => item.target?.kind === kind && item.target.id === id),
    [reminders],
  );

  const saveFor = useCallback(
    async (target: ReminderTarget, draft: ReminderDraft | null) => {
      // Read the truth, not the list on screen: it may be a moment behind.
      let current: Reminder | undefined;
      try {
        current = (await api.remindersList(target))[0];
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
      if (!draft) {
        return current ? attempt(() => api.remindersDelete(current.id)) : true;
      }
      if (!current) return attempt(() => api.remindersCreate({ target, ...draft }));
      if (sameDraft(draftOf(current), draft)) return true;
      return attempt(() => api.remindersUpdate(current.id, draft));
    },
    [api, attempt],
  );

  const quickAdd = useCallback(
    (text: string) => attempt(() => api.remindersQuickAdd(text)),
    [api, attempt],
  );

  return useMemo(
    () => ({
      reminders,
      waiting: reminders.filter((item) => item.state === 'notified'),
      next: reminders.find((item) => item.state === 'scheduled') ?? null,
      forTarget,
      error,
      lastDeleted: undo.offered,
      snooze,
      done,
      remove,
      undoDelete,
      saveFor,
      quickAdd,
      dismissError: () => setError(null),
    }),
    [
      reminders,
      forTarget,
      error,
      undo.offered,
      snooze,
      done,
      remove,
      undoDelete,
      saveFor,
      quickAdd,
    ],
  );
}
