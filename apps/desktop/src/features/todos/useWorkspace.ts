import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  DataApi,
  SeriesBadge,
  Space,
  StepCount,
  Todo,
  TodoCounts,
  TodoSort,
  UiError,
} from '@/lib/ipc/data';
import { toUiError } from '@/lib/ipc/data';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { reordered } from './reorder';
import { defaultSort, filterTodos, sortKey, sortTodos } from './sort';
import { canHideDone, listOptions, shownTodos, type TodoListView } from './todoListing';
import { useTodoActions, type TodoActions } from './useTodoActions';

/** Everything a panel needs about the Spaces and the todos of the active one. */
export interface Workspace extends TodoActions {
  /** The Spaces in use, in order. */
  spaces: Space[];
  archivedSpaces: Space[];
  activeSpace: Space | null;
  todos: Todo[];
  counts: TodoCounts | null;
  /** Ticked and total steps of each todo of the Space that has steps, by todo id ("2/3"). */
  stepCounts: ReadonlyMap<string, StepCount>;
  /** Where each todo of a repeat series stands ("2 of 3", or a repeat mark), by todo id. */
  repeatBadges: ReadonlyMap<string, SeriesBadge>;
  view: TodoListView;
  /** The order of the list, remembered per Space and view. */
  sort: TodoSort;
  /** Only starred todos are shown (in every view, until switched off). */
  starredOnly: boolean;
  /** The completed todos of this view are hidden (remembered per view; never in Done). */
  doneHidden: boolean;
  /** How many completed todos the view holds (shown or not), for "3 completed". */
  completedCount: number;
  loading: boolean;
  error: UiError | null;
  selectSpace: (id: string) => void;
  selectView: (view: TodoListView) => void;
  setSort: (sort: TodoSort) => void;
  setStarredOnly: (on: boolean) => void;
  setDoneHidden: (hidden: boolean) => void;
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
  const [stepCounts, setStepCounts] = useState<ReadonlyMap<string, StepCount>>(() => new Map());
  const [repeatBadges, setRepeatBadges] = useState<ReadonlyMap<string, SeriesBadge>>(
    () => new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [view, setView] = useState<TodoListView>('open');
  const [sorts, setSorts] = useState<Partial<Record<string, TodoSort>>>({});
  const [starredOnly, setStarredOnly] = useState(false);
  const [hiddenViews, setHiddenViews] = useState<ReadonlySet<string>>(() => new Set());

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
      const [nextTodos, nextCounts, nextSteps, nextBadges] = active
        ? await Promise.all([
            api.todosList(listOptions(active.id, viewRef.current)),
            api.todosCounts(active.id),
            // Without the step counts the list still shows; only the "2/3" is missing.
            api.stepsCounts(active.id).catch(() => [] as StepCount[]),
            // The same for the repeat badges.
            api.seriesBadges(active.id).catch(() => [] as SeriesBadge[]),
          ])
        : [[], null, [] as StepCount[], [] as SeriesBadge[]];
      if (mine !== request.current) return; // a newer load is on its way
      activeIdRef.current = active?.id ?? null;
      setAllSpaces(everySpace);
      setActiveId(active?.id ?? null);
      setTodos(nextTodos);
      setCounts(nextCounts);
      setStepCounts(new Map((nextSteps ?? []).map((count) => [count.todoId, count])));
      setRepeatBadges(new Map((nextBadges ?? []).map((badge) => [badge.todoId, badge])));
      setLoading(false);
    } catch (failure) {
      if (mine !== request.current) return;
      setError(toUiError(failure));
      setLoading(false);
    }
  }, [api]);

  // The remembered sorts and hidden views are read once; this window is the only one that changes
  // them while open.
  useEffect(() => {
    let live = true;
    api
      .todosSortsGet()
      .then((remembered) => {
        if (live) setSorts(remembered ?? {});
      })
      .catch(() => {
        // Not knowing the sorts only means the default order is shown.
      });
    api
      .todosDoneHiddenGet()
      .then((views) => {
        if (live) setHiddenViews(new Set(views ?? []));
      })
      .catch(() => {
        // Not knowing it only means completed todos are shown, as by default.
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
  const sort: TodoSort = (currentKey !== null ? sorts[currentKey] : undefined) ?? defaultSort(view);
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
  const doneHidden = canHideDone(view) && hiddenViews.has(view);
  const setDoneHidden = useCallback(
    (hidden: boolean) => {
      if (!canHideDone(view)) return;
      setHiddenViews((current) => {
        const next = new Set(current);
        if (hidden) next.add(view);
        else next.delete(view);
        return next;
      });
      api
        .todosDoneHiddenSet(view, hidden)
        .catch((failure: unknown) => setError(toUiError(failure)));
    },
    [api, view],
  );

  const visible = filterTodos(shownTodos(todos, view, nowMs), starredOnly);
  const completedCount =
    view === 'done' ? 0 : visible.filter((todo) => todo.doneAt !== null).length;
  const listed = doneHidden ? visible.filter((todo) => todo.doneAt === null) : visible;

  const shown = sortTodos(listed, sort, i18n.language);
  // Moving a todo in a list sorted another way makes that list, as it is shown, the person's own order (D-150).
  const move = (todo: Todo, after: string | null) => {
    if (sort === 'manual') {
      actions.move(todo, after);
      return;
    }
    const usual = sort;
    setSort('manual');
    actions.arrange(reordered(shown, todo.id, after), todo, () => setSort(usual));
  };

  return {
    ...actions,
    move,
    spaces,
    archivedSpaces,
    activeSpace,
    todos: shown,
    counts,
    stepCounts,
    repeatBadges,
    view,
    sort,
    starredOnly,
    setSort,
    setStarredOnly,
    doneHidden,
    completedCount,
    setDoneHidden,
    loading,
    error,
    selectSpace,
    selectView,
    dismissError,
  };
}
