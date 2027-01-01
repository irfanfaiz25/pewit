import { useCallback, useEffect, useRef, useState } from 'react';
import { SAVE_AFTER_MS } from '@/features/data/saving';
import type { TodoStep } from '@/lib/ipc/data';
import { useSaveMoments } from '@/lib/useSaveMoments';
import type { StepsState } from './useSteps';

/** The key of the line that adds a step. */
export const NEW_STEP = 'new';

export interface StepWords {
  /** What stands in the field of a step (or of the new one) while it is being changed. */
  draft: (id: string) => string | undefined;
  type: (id: string, title: string) => void;
  /** The person left the field: it is saved, and an emptied step is as it was. False when it could not be saved. */
  commit: (id: string) => Promise<boolean>;
  /** Commits every field. False when one of them could not be saved. */
  settle: () => Promise<boolean>;
  /** The step is deleted: when it comes back, it has the words it was stored with. */
  forget: (id: string) => void;
  /** A step that is saved while its line is still being written; it is not a row of the list yet. */
  unfinished: string | null;
}

/**
 * The words of the steps while they are typed (D-198). They are saved like the rest of the open todo: a moment after the last
 * key and at once when a field is left. A new step is stored while it is still in its line, so nothing typed is ever only on
 * the screen.
 */
export function useStepWords(steps: StepsState): StepWords {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [unfinished, setUnfinished] = useState<string | null>(null);
  const now = useRef(drafts);
  const made = useRef<TodoStep | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const list = useRef(steps);
  useEffect(() => {
    list.current = steps;
  }, [steps]);

  const put = useCallback((next: Record<string, string>) => {
    now.current = next;
    setDrafts(next);
  }, []);

  /** Stores the line of the new step: made with its first words, and renamed or taken back after that. */
  const storeNew = useCallback(async (title: string): Promise<boolean> => {
    const step = made.current;
    if (!step) {
      if (!title.trim()) return true;
      made.current = await list.current.add(title);
      setUnfinished(made.current?.id ?? null);
      return made.current !== null;
    }
    if (!title.trim()) {
      made.current = null;
      setUnfinished(null);
      await list.current.discard(step.id);
      return true;
    }
    if (!(await list.current.rename(step, title))) return false;
    made.current = { ...step, title: title.trim() };
    return true;
  }, []);

  /** Stores one line as it is now. False when it could not be. */
  const store = useCallback(
    async (id: string): Promise<boolean> => {
      const title = now.current[id];
      if (title === undefined) return true;
      if (id === NEW_STEP) return storeNew(title);
      const step = list.current.steps.find((one) => one.id === id);
      return !step || !title.trim() || list.current.rename(step, title);
    },
    [storeNew],
  );

  const inLine = useCallback(<T>(work: () => Promise<T>) => {
    const next = line.current.then(work);
    line.current = next.catch(() => undefined);
    return next;
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    return inLine(async () => {
      for (const id of Object.keys(now.current)) await store(id);
    });
  }, [inLine, store]);

  const drop = useCallback(
    (id: string) =>
      put(Object.fromEntries(Object.entries(now.current).filter(([key]) => key !== id))),
    [put],
  );

  const commit = useCallback(
    (id: string) => {
      if (id !== NEW_STEP) {
        return inLine(async () => {
          const title = now.current[id];
          // What could not be saved stays in its field, and so does what was typed in the meantime.
          if (!(await store(id))) return false;
          if (now.current[id] === title) drop(id);
          return true;
        });
      }
      // The line is free at once: the next step may be typed before this one is stored.
      const title = now.current[NEW_STEP];
      if (title === undefined) return Promise.resolve(true);
      drop(NEW_STEP);
      return inLine(async () => {
        const saved = await storeNew(title);
        if (!saved && now.current[NEW_STEP] === undefined) {
          put({ ...now.current, [NEW_STEP]: title });
          return false;
        }
        made.current = null;
        setUnfinished(null);
        return saved;
      });
    },
    [inLine, store, storeNew, drop, put],
  );

  const settle = useCallback(async () => {
    clearTimeout(timer.current);
    let saved = true;
    for (const id of Object.keys(now.current)) saved = (await commit(id)) && saved;
    return saved;
  }, [commit]);

  useSaveMoments(flush);
  const leave = useRef(settle);
  useEffect(() => {
    leave.current = settle;
  }, [settle]);
  useEffect(() => () => void leave.current(), []);

  return {
    draft: (id) => drafts[id],
    type: useCallback(
      (id: string, title: string) => {
        put({ ...now.current, [id]: title });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
      },
      [put, flush],
    ),
    commit,
    settle,
    forget: drop,
    unfinished,
  };
}
