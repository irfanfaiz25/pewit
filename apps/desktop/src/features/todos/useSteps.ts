import { useCallback, useEffect, useRef, useState } from 'react';
import { UNDO_MS } from '@/features/data/undo';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { toUiError, type DataApi, type TodoStep, type UiError } from '@/lib/ipc/data';

/** The steps of one todo and what can be done to them, for the open todo. */
export interface StepsState {
  steps: TodoStep[];
  loading: boolean;
  error: UiError | null;
  /** The step deleted last, offered for a few seconds to put back. */
  lastDeleted: TodoStep | null;
  /** Resolves to the new step, or to null when it could not be added. */
  add: (title: string) => Promise<TodoStep | null>;
  rename: (step: TodoStep, title: string) => Promise<boolean>;
  /** Ticks or unticks a step; resolves to whether every step is now ticked. */
  setDone: (step: TodoStep, done: boolean) => Promise<boolean>;
  /** Moves a step one place up (-1) or down (1). */
  move: (step: TodoStep, direction: -1 | 1) => void;
  /** Puts `id` where `targetId` is (a drop). */
  moveTo: (id: string, targetId: string) => void;
  remove: (step: TodoStep) => void;
  /** Takes back a step that was never finished: nothing to undo. */
  discard: (id: string) => Promise<void>;
  undoDelete: () => void;
  reload: () => void;
}

/** A list with one item moved from `from` to `to` (indexes). */
export function movedItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/**
 * Loads a todo's steps and changes them. Changes show at once and are saved right away (a step is
 * its own record); a refused change reloads the truth.
 */
export function useSteps(api: DataApi, todoId: string): StepsState {
  const [steps, setSteps] = useState<TodoStep[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [lastDeleted, setLastDeleted] = useState<TodoStep | null>(null);
  const request = useRef(0);
  // The latest list, for actions that need it right away (a tick, a move) without a re-render.
  const stepsRef = useRef<TodoStep[]>([]);
  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  const reload = useCallback(() => {
    const mine = ++request.current;
    api
      .stepsList(todoId)
      .then((next) => {
        if (mine !== request.current) return;
        setSteps(next ?? []);
        setLoading(false);
      })
      .catch((failure: unknown) => {
        if (mine !== request.current) return;
        setError(toUiError(failure));
        setLoading(false);
      });
  }, [api, todoId]);

  useEffect(() => {
    const first = setTimeout(reload, 0);
    return () => clearTimeout(first);
  }, [reload]);
  useReloadOnChange(api, reload);

  useEffect(() => {
    if (!lastDeleted) return;
    const timer = setTimeout(() => setLastDeleted(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [lastDeleted]);

  const failed = useCallback(
    (failure: unknown) => {
      setError(toUiError(failure));
      reload();
    },
    [reload],
  );

  const add = useCallback(
    async (title: string) => {
      if (!title.trim()) return null;
      try {
        const step = await api.stepsAdd(todoId, title);
        setSteps((current) => [...current, step]);
        setError(null);
        return step;
      } catch (failure) {
        setError(toUiError(failure));
        return null;
      }
    },
    [api, todoId],
  );

  const rename = useCallback(
    async (step: TodoStep, title: string) => {
      if (title.trim() === step.title) return true;
      try {
        const saved = await api.stepsRename(step.id, title);
        setSteps((current) => current.map((item) => (item.id === step.id ? saved : item)));
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api],
  );

  const setDone = useCallback(
    async (step: TodoStep, done: boolean) => {
      const next = stepsRef.current.map((item) =>
        item.id === step.id ? { ...item, doneAt: done ? Date.now() : null } : item,
      );
      stepsRef.current = next;
      setSteps(next);
      try {
        await api.stepsSetDone(step.id, done);
        setError(null);
        return done && next.length > 0 && next.every((item) => item.doneAt !== null);
      } catch (failure) {
        failed(failure);
        return false;
      }
    },
    [api, failed],
  );

  const saveOrder = useCallback(
    (next: TodoStep[]) => {
      stepsRef.current = next;
      setSteps(next);
      api
        .stepsReorder(
          todoId,
          next.map((item) => item.id),
        )
        .catch(failed);
    },
    [api, todoId, failed],
  );

  const move = useCallback(
    (step: TodoStep, direction: -1 | 1) => {
      const current = stepsRef.current;
      const from = current.findIndex((item) => item.id === step.id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= current.length) return;
      saveOrder(movedItem(current, from, to));
    },
    [saveOrder],
  );

  const moveTo = useCallback(
    (id: string, targetId: string) => {
      const current = stepsRef.current;
      const from = current.findIndex((item) => item.id === id);
      const to = current.findIndex((item) => item.id === targetId);
      if (from < 0 || to < 0 || from === to) return;
      saveOrder(movedItem(current, from, to));
    },
    [saveOrder],
  );

  const discard = useCallback(
    async (id: string) => {
      setSteps((current) => current.filter((item) => item.id !== id));
      await api.stepsDelete(id).catch(failed);
    },
    [api, failed],
  );

  const remove = useCallback(
    (step: TodoStep) => {
      setSteps((current) => current.filter((item) => item.id !== step.id));
      api
        .stepsDelete(step.id)
        .then((gone) => setLastDeleted(gone ?? step))
        .catch(failed);
    },
    [api, failed],
  );

  const undoDelete = useCallback(() => {
    const step = lastDeleted;
    if (!step) return;
    setLastDeleted(null);
    api.stepsRestore([step]).then(reload).catch(failed);
  }, [api, lastDeleted, reload, failed]);

  return {
    steps,
    loading,
    error,
    lastDeleted,
    add,
    rename,
    setDone,
    move,
    moveTo,
    remove,
    discard,
    undoDelete,
    reload,
  };
}
