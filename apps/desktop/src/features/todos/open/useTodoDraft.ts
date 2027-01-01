import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { SAVE_AFTER_MS } from '@/features/data/saving';
import { toUiError, type DataApi, type TodoSnapshot, type UiError } from '@/lib/ipc/data';
import { useSaveMoments } from '@/lib/useSaveMoments';
import {
  PARTS,
  patchOf,
  sameContent,
  samePart,
  wordsOf,
  type TodoDue,
  type TodoPart,
  type TodoWords,
} from './snapshot';

export interface TodoDraft {
  words: TodoWords;
  /** The todo as it is stored now. */
  latest: TodoSnapshot;
  /** Something is stored now that was not there when the todo was opened. */
  changed: boolean;
  /** It was changed somewhere else while the person was typing. */
  outside: boolean;
  /** It was deleted somewhere else. */
  gone: boolean;
  error: UiError | null;
  /** Goes up when the note got another text than the one typed here, so the editor starts again with it. */
  version: number;
  setTitle: (title: string) => void;
  setNotes: (notes: string) => void;
  /** Saved at once: a date is chosen, not typed. */
  setDue: (due: TodoDue) => void;
  /** The person left a field: from now on a change from outside may show in it. */
  rest: () => void;
  /** Saves what is not saved yet. False when it could not be; it is kept and tried again with the next change or call. */
  flush: () => Promise<boolean>;
  /** Runs another change of this todo after what was typed is saved, and reads what became of it. */
  act: (work: () => Promise<unknown>) => Promise<boolean>;
  /** Brings back the todo as it was when it was opened. */
  undo: () => Promise<boolean>;
  /** These steps are todos of their own now: Undo leaves them alone. */
  forgetSteps: (ids: readonly string[]) => void;
  /** What is typed here counts for the next ones of the series too. */
  saveForSeries: () => Promise<boolean>;
  /** Everything that has to be stored before the todo may go. */
  settle: () => Promise<boolean>;
  /** How it stands right now, for whoever leaves it. */
  state: () => { changed: boolean; gone: boolean; before: TodoSnapshot; asksForSeries: boolean };
}

/**
 * The open todo (D-198). It is saved a moment after the last key and at once when it is left, one request at a time and in
 * order, and only the parts that changed. A change from outside shows, unless the person is writing in that very part: then
 * their text stays and is saved over it.
 */
export function useTodoDraft(api: DataApi, opened: TodoSnapshot): TodoDraft {
  const id = opened.todo.id;
  const [words, setWords] = useState(() => wordsOf(opened.todo));
  const [latest, setLatest] = useState(opened);
  const [before, setBefore] = useState(opened);
  const [outside, setOutside] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const [version, setVersion] = useState(0);

  /** What the page shows, what of it is stored, and what the store last said (it trims a title). */
  const now = useRef(words);
  const stored = useRef(words);
  const known = useRef(words);
  const newest = useRef(opened);
  const start = useRef(opened);
  const lost = useRef(false);
  const typing = useRef<TodoPart | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<unknown>>(Promise.resolve());

  /** One request at a time, in order: an older text never lands on a newer one, and what is read is never from before. */
  const inLine = useCallback(<T>(work: () => Promise<T>): Promise<T> => {
    const next = line.current.then(work);
    line.current = next.catch(() => undefined);
    return next;
  }, []);

  const show = useCallback((snapshot: TodoSnapshot) => {
    newest.current = snapshot;
    setLatest(snapshot);
  }, []);

  const failed = useCallback((failure: unknown): false => {
    const problem = toUiError(failure);
    if (problem.code === 'not_found' && problem.entity === 'todo') {
      lost.current = true;
      setGone(true);
    } else setError(problem);
    return false;
  }, []);

  /** The parts that are not stored yet. An empty title is never one of them: the old one stays. */
  const unsaved = useCallback(
    () =>
      PARTS.filter(
        (part) =>
          !samePart(part, now.current, stored.current) &&
          (part !== 'title' || now.current.title.trim() !== ''),
      ),
    [],
  );

  const save = useCallback(async (): Promise<boolean> => {
    const parts = unsaved();
    if (parts.length === 0 || lost.current) return true;
    const sent = now.current;
    try {
      const todo = await api.todosUpdate(id, patchOf(sent, parts));
      const back = wordsOf(todo);
      for (const part of parts) {
        stored.current = { ...stored.current, [part]: sent[part] };
        known.current = { ...known.current, [part]: back[part] };
      }
      show({ ...newest.current, todo });
      setError(null);
      return true;
    } catch (failure) {
      return failed(failure);
    }
  }, [api, id, unsaved, show, failed]);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    return inLine(save);
  }, [inLine, save]);

  const soon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
  }, [flush]);

  const put = useCallback((next: TodoWords) => {
    now.current = next;
    setWords(next);
  }, []);

  /** Takes over what the store says, but never a part the person is writing in. */
  const absorb = useCallback(
    (snapshot: TodoSnapshot) => {
      const next = wordsOf(snapshot.todo);
      let shown = now.current;
      let kept = false;
      for (const part of PARTS) {
        if (samePart(part, next, known.current)) continue;
        const mine = typing.current === part || !samePart(part, now.current, stored.current);
        known.current = { ...known.current, [part]: next[part] };
        stored.current = { ...stored.current, [part]: next[part] };
        if (mine && !samePart(part, now.current, next)) {
          kept = true;
          continue;
        }
        shown = { ...shown, [part]: next[part] };
        if (part === 'notes') setVersion((count) => count + 1);
      }
      if (shown !== now.current) put(shown);
      show(snapshot);
      if (kept) {
        setOutside(true);
        soon();
      }
    },
    [put, show, soon],
  );

  const read = useCallback(async () => {
    if (lost.current) return;
    try {
      absorb(await api.todosSnapshot(id));
    } catch (failure) {
      // Only a todo that is gone matters here; anything else is said when something is saved.
      if (toUiError(failure).code === 'not_found') failed(failure);
    }
  }, [api, id, absorb, failed]);
  useReloadOnChange(
    api,
    useCallback(() => void inLine(read), [inLine, read]),
  );

  const act = useCallback(
    (work: () => Promise<unknown>) => {
      clearTimeout(timer.current);
      return inLine(async () => {
        if (!(await save())) return false;
        try {
          await work();
          setError(null);
        } catch (failure) {
          return failed(failure);
        }
        await read();
        return true;
      });
    },
    [inLine, save, read, failed],
  );

  const undo = useCallback(() => {
    clearTimeout(timer.current);
    return inLine(async () => {
      try {
        const snapshot = await api.todosRestoreEdit(start.current);
        const back = wordsOf(snapshot.todo);
        clearTimeout(timer.current);
        typing.current = null;
        known.current = back;
        stored.current = back;
        put(back);
        show(snapshot);
        setVersion((count) => count + 1);
        setOutside(false);
        setError(null);
        return true;
      } catch (failure) {
        return failed(failure);
      }
    });
  }, [api, inLine, put, show, failed]);

  const saveForSeries = useCallback(
    () =>
      act(() => {
        const title = now.current.title.trim() ? now.current.title : stored.current.title;
        return api.todosUpdateSeries(id, patchOf({ ...now.current, title }, PARTS));
      }),
    [act, api, id],
  );

  const settle = useCallback(async () => {
    if (!(await flush())) return lost.current;
    const { series, todo } = newest.current;
    // It repeats since it was opened, so there is nothing to ask: what was typed after that is what repeats.
    const behind =
      series !== null &&
      start.current.series === null &&
      todo.doneAt === null &&
      (series.title !== todo.title ||
        series.notes !== todo.notes ||
        series.dueTime !== todo.dueTime);
    return behind && !lost.current ? saveForSeries() : true;
  }, [flush, saveForSeries]);

  useSaveMoments(flush);
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    words,
    latest,
    changed: !sameContent(before, latest),
    outside,
    gone,
    error,
    version,
    setTitle: useCallback(
      (title: string) => {
        typing.current = 'title';
        put({ ...now.current, title });
        soon();
      },
      [put, soon],
    ),
    setNotes: useCallback(
      (notes: string) => {
        typing.current = 'notes';
        put({ ...now.current, notes });
        soon();
      },
      [put, soon],
    ),
    setDue: useCallback(
      (due: TodoDue) => {
        put({ ...now.current, due });
        void act(() => Promise.resolve());
      },
      [put, act],
    ),
    rest: useCallback(() => {
      typing.current = null;
    }, []),
    flush,
    act,
    undo,
    forgetSteps: useCallback((ids: readonly string[]) => {
      const { steps } = start.current;
      start.current = { ...start.current, steps: steps.filter((step) => !ids.includes(step.id)) };
      setBefore(start.current);
    }, []),
    saveForSeries,
    settle,
    state: useCallback(() => {
      const was = start.current;
      const { todo, series } = newest.current;
      return {
        changed: !sameContent(was, newest.current),
        gone: lost.current,
        before: was,
        asksForSeries:
          series !== null &&
          was.series?.id === series.id &&
          todo.doneAt === null &&
          (todo.title !== was.todo.title ||
            todo.notes !== was.todo.notes ||
            todo.dueTime !== was.todo.dueTime),
      };
    }, []),
  };
}
