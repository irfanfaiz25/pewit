import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DataApi, Space, Todo, TodoCounts, TodoSort, UiError } from '@/lib/ipc/data';
import { toUiError } from '@/lib/ipc/data';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { filterTodos, sortKey, sortTodos } from './sort';
import { listOptions, shownTodos, type TodoListView } from './todoListing';
import { useTodoActions, type TodoActions } from './useTodoActions';

/** Everything a panel needs about the Spaces and the todos of the active one. */
export interface Workspace extends TodoActions {
  /** The Spaces in use, in order. */
  spaces: Space[];
  archivedSpaces: Space[];
  activeSpace: Space | null;
  todos: Todo[];
  counts: TodoCounts | null;
  view: TodoListView;
  /** The order of the list, remembered per Space and view. */
  sort: TodoSort;
  /** Only starred todos are shown (in every view, until switched off). */
  starredOnly: boolean;
  loading: boolean;
  error: UiError | null;
  selectSpace: (id: string) => void;
  selectView: (view: TodoListView) => void;
  setSort: (sort: TodoSort) => void;
  setStarredOnly: (on: boolean) => void;
  dismissError: () => void;
}

/**
 * The Spaces, the todos of the active Space with their counts, and the actions on them. This hook
 * owns the loading (Spaces and todos are read together, so a screen never mixes two moments);
 * the actions live in `useTodoActions`. Reloads whenever anything changes, in this window or another.
 */
export function useWorkspace(api: DataApi): Workspace {
  const { i18n } = useTranslation();
  const [allSpaces, setAllSpaces] = useState<Space[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [counts, setCounts] = useState<TodoCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [view, setView] = useState<TodoListView>('open');
  const [sorts, setSorts] = useState<Partial<Record<string, TodoSort>>>({});
  const [starredOnly, setStarredOnly] = useState(false);

  const activeIdRef = useRef<string | null>(null);
  const viewRef = useRef<TodoListView>('open');
  const request = useRef(0);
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

  // The remembered sorts are read once; this window is the only one that changes them while open.
  useEffect(() => {
    let live = true;
    api
      .todosSortsGet()
      .then((remembered) => {
        if (live) setSorts(remembered ?? {});
      })
      .catch(() => {
        // Not knowing the sorts only means the manual order is shown.
      });
    return () => {
      live = false;
    };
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

  const activeSpaceId = useCallback(() => activeIdRef.current, []);
  const actions = useTodoActions({ api, activeSpaceId, setTodos, setError, reload });

  const dismissError = useCallback(() => setError(null), []);

  const currentKey = activeId === null ? null : sortKey(activeId, view);
  const sort: TodoSort = (currentKey !== null ? sorts[currentKey] : undefined) ?? 'manual';
  const setSort = useCallback(
    (next: TodoSort) => {
      if (currentKey === null) return;
      setSorts((current) => ({ ...current, [currentKey]: next }));
      api.todosSortSet(currentKey, next).catch((failure: unknown) => setError(toUiError(failure)));
    },
    [api, currentKey],
  );

  const spaces = allSpaces.filter((space) => !space.archived);
  const archivedSpaces = allSpaces.filter((space) => space.archived);
  const activeSpace = spaces.find((space) => space.id === activeId) ?? null;
  return {
    ...actions,
    spaces,
    archivedSpaces,
    activeSpace,
    todos: sortTodos(filterTodos(shownTodos(todos, view, nowMs), starredOnly), sort, i18n.language),
    counts,
    view,
    sort,
    starredOnly,
    setSort,
    setStarredOnly,
    loading,
    error,
    selectSpace,
    selectView,
    dismissError,
  };
}
