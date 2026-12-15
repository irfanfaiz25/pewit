import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataApi, Space, Todo, TodoCounts, UiError } from '@/lib/ipc/data';
import { toUiError } from '@/lib/ipc/data';
import { visibleTodos } from './due';

/** How long the "deleted, undo?" offer stays. */
export const UNDO_MS = 6000;
/** Events that arrive together (several windows, several changes) cause one reload. */
const RELOAD_DEBOUNCE_MS = 30;

export interface Workspace {
  spaces: Space[];
  activeSpace: Space | null;
  todos: Todo[];
  counts: TodoCounts | null;
  loading: boolean;
  error: UiError | null;
  /** The todo that was just deleted and can still be brought back. */
  lastDeleted: Todo | null;
  selectSpace: (id: string) => void;
  /** Switches to the next Space (a menu comes with Phase 3). */
  cycleSpace: () => void;
  quickAdd: (text: string) => Promise<boolean>;
  setDone: (todo: Todo, done: boolean) => void;
  remove: (todo: Todo) => void;
  undoDelete: () => void;
  dismissError: () => void;
}

/**
 * The data a panel needs: the Spaces, the todos of the active Space with their counts, and the
 * actions on them. Reloads whenever anything changes, in this window or another.
 */
export function useWorkspace(api: DataApi): Workspace {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [counts, setCounts] = useState<TodoCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [lastDeleted, setLastDeleted] = useState<Todo | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeIdRef = useRef<string | null>(null);
  const request = useRef(0);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const nextSpaces = await api.spacesList(false);
      const active =
        nextSpaces.find((space) => space.id === activeIdRef.current) ?? nextSpaces[0] ?? null;
      const [nextTodos, nextCounts] = active
        ? await Promise.all([
            api.todosList({ spaceId: active.id, view: 'all', includeDone: true }),
            api.todosCounts(active.id),
          ])
        : [[], null];
      if (mine !== request.current) return; // a newer load is on its way
      activeIdRef.current = active?.id ?? null;
      setSpaces(nextSpaces);
      setActiveId(active?.id ?? null);
      setTodos(nextTodos);
      setCounts(nextCounts);
      setLoading(false);
    } catch (failure) {
      if (mine !== request.current) return;
      setError(toUiError(failure));
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  // Completed todos fade out of the list after a while; this clock lets the list notice.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void api
      .onChanged(() => {
        clearTimeout(timer);
        timer = setTimeout(() => void load(), RELOAD_DEBOUNCE_MS);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      clearTimeout(timer);
      unlisten?.();
    };
  }, [api, load]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const selectSpace = useCallback(
    (id: string) => {
      activeIdRef.current = id;
      setActiveId(id);
      void load();
    },
    [load],
  );

  const cycleSpace = useCallback(() => {
    const index = spaces.findIndex((space) => space.id === activeIdRef.current);
    const next = spaces[(index + 1) % Math.max(spaces.length, 1)];
    if (next && next.id !== activeIdRef.current) selectSpace(next.id);
  }, [spaces, selectSpace]);

  const quickAdd = useCallback(
    async (text: string) => {
      const space = activeIdRef.current;
      if (!space) return false;
      try {
        await api.todosQuickAdd(space, text);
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
    (todo: Todo, done: boolean) => {
      // Optimistic: the checkbox answers at once; a failure reloads the truth.
      setTodos((current) =>
        current.map((item) =>
          item.id === todo.id ? { ...item, doneAt: done ? Date.now() : null } : item,
        ),
      );
      api.todosSetDone(todo.id, done).catch((failure: unknown) => {
        setError(toUiError(failure));
        void load();
      });
    },
    [api, load],
  );

  const remove = useCallback(
    (todo: Todo) => {
      setTodos((current) => current.filter((item) => item.id !== todo.id));
      api
        .todosDelete(todo.id)
        .then(() => {
          setLastDeleted(todo);
          clearTimeout(undoTimer.current);
          undoTimer.current = setTimeout(() => setLastDeleted(null), UNDO_MS);
        })
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load],
  );

  const undoDelete = useCallback(() => {
    const todo = lastDeleted;
    if (!todo) return;
    clearTimeout(undoTimer.current);
    setLastDeleted(null);
    api.todosRestore(todo.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, lastDeleted]);

  const dismissError = useCallback(() => setError(null), []);

  const activeSpace = spaces.find((space) => space.id === activeId) ?? null;
  return {
    spaces,
    activeSpace,
    todos: visibleTodos(todos, nowMs),
    counts,
    loading,
    error,
    lastDeleted,
    selectSpace,
    cycleSpace,
    quickAdd,
    setDone,
    remove,
    undoDelete,
    dismissError,
  };
}
