import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataApi, Space, Todo, TodoCounts, UiError } from '@/lib/ipc/data';
import { toUiError } from '@/lib/ipc/data';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { visibleTodos } from './due';
import { reordered } from './reorder';
import type { TodoFields } from './TodoEditor';

/** The lists a Space's todos can be seen as. `open` also keeps what was completed in the last day. */
export const TODO_VIEWS = ['open', 'today', 'upcoming', 'done'] as const;
export type TodoListView = (typeof TODO_VIEWS)[number];

/** How long the "deleted, undo?" offer stays. */
export const UNDO_MS = 6000;

export interface Workspace {
  /** The Spaces in use, in order. */
  spaces: Space[];
  archivedSpaces: Space[];
  activeSpace: Space | null;
  todos: Todo[];
  counts: TodoCounts | null;
  view: TodoListView;
  loading: boolean;
  error: UiError | null;
  /** The todo that was just deleted and can still be brought back. */
  lastDeleted: Todo | null;
  selectSpace: (id: string) => void;
  selectView: (view: TodoListView) => void;
  quickAdd: (text: string) => Promise<boolean>;
  setDone: (todo: Todo, done: boolean) => void;
  /** Saves the edited fields of a todo; resolves true when it was saved. */
  update: (todo: Todo, fields: TodoFields) => Promise<boolean>;
  /** Puts a todo right after another one (`null` = first); only the Open view can be reordered. */
  move: (todo: Todo, after: string | null) => void;
  remove: (todo: Todo) => void;
  undoDelete: () => void;
  dismissError: () => void;
}

/** What to ask the backend for, so each view is answered by the database and not by the screen. */
function listOptions(spaceId: string, view: TodoListView) {
  switch (view) {
    case 'today':
    case 'upcoming':
      return { spaceId, view, includeDone: false };
    default:
      return { spaceId, view: 'all' as const, includeDone: true };
  }
}

/** The todos to show for a view; `open` hides what was completed more than a day ago. */
export function shownTodos(todos: Todo[], view: TodoListView, nowMs: number): Todo[] {
  if (view === 'done') {
    return todos
      .filter((todo) => todo.doneAt !== null)
      .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  }
  return visibleTodos(todos, nowMs);
}

/**
 * The data a panel needs: the Spaces, the todos of the active Space with their counts, and the
 * actions on them. Reloads whenever anything changes, in this window or another.
 */
export function useWorkspace(api: DataApi): Workspace {
  const [allSpaces, setAllSpaces] = useState<Space[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [counts, setCounts] = useState<TodoCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [lastDeleted, setLastDeleted] = useState<Todo | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [view, setView] = useState<TodoListView>('open');

  const activeIdRef = useRef<string | null>(null);
  const viewRef = useRef<TodoListView>('open');
  const request = useRef(0);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const everySpace = await api.spacesList(true);
      const nextSpaces = everySpace.filter((space) => !space.archived);
      const active =
        nextSpaces.find((space) => space.id === activeIdRef.current) ?? nextSpaces[0] ?? null;
      const [nextTodos, nextCounts] = active
        ? await Promise.all([
            api.todosList(listOptions(active.id, viewRef.current)),
            api.todosCounts(active.id),
          ])
        : [[], null];
      if (mine !== request.current) return; // a newer load is on its way
      activeIdRef.current = active?.id ?? null;
      setAllSpaces(everySpace);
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

  const reload = useCallback(() => void load(), [load]);
  useReloadOnChange(api, reload);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const selectSpace = useCallback(
    (id: string) => {
      activeIdRef.current = id;
      setActiveId(id);
      void load();
    },
    [load],
  );

  const selectView = useCallback(
    (next: TodoListView) => {
      viewRef.current = next;
      setView(next);
      void load();
    },
    [load],
  );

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

  const update = useCallback(
    async (todo: Todo, fields: TodoFields) => {
      try {
        const dueDate = fields.dueDate || null;
        await api.todosUpdate(todo.id, {
          title: fields.title,
          notes: fields.notes,
          clearDue: dueDate === null,
          dueDate,
          dueTime: dueDate ? fields.dueTime || null : null,
        });
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api],
  );

  const move = useCallback(
    (todo: Todo, after: string | null) => {
      // Optimistic: the row moves at once; a failure reloads the truth.
      setTodos((current) => reordered(current, todo.id, after));
      api.todosMove(todo.id, after ?? undefined).catch((failure: unknown) => {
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

  const spaces = allSpaces.filter((space) => !space.archived);
  const archivedSpaces = allSpaces.filter((space) => space.archived);
  const activeSpace = spaces.find((space) => space.id === activeId) ?? null;
  return {
    spaces,
    archivedSpaces,
    activeSpace,
    todos: shownTodos(todos, view, nowMs),
    counts,
    view,
    loading,
    error,
    lastDeleted,
    selectSpace,
    selectView,
    quickAdd,
    setDone,
    update,
    move,
    remove,
    undoDelete,
    dismissError,
  };
}
