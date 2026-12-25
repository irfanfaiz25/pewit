import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import {
  toUiError,
  type DataApi,
  type NewTaskLine,
  type Postpone,
  type Todo,
  type TodoBulk,
  type TodoStep,
  type UiError,
} from '@/lib/ipc/data';
import { placesInOrder, reordered } from './reorder';
import type { TodoFields } from './TodoEditor';

interface TodoActionsDeps {
  api: DataApi;
  /** The id of the active Space, read when an action runs (never stale). */
  activeSpaceId: () => string | null;
  setTodos: Dispatch<SetStateAction<Todo[]>>;
  setError: (error: UiError | null) => void;
  /** Reloads the truth from the database after an optimistic change failed. */
  reload: () => void;
}

/** A flag of a todo that is switched on and off from its row. */
export type TodoFlag = 'upNext' | 'blocked' | 'starred';

/** A change the selection bar (or a row's menu) makes to one or more todos. */
export type BulkChange =
  | { kind: 'done'; done: boolean }
  | { kind: 'starred'; starred: boolean }
  | { kind: 'delete' }
  | { kind: 'move'; spaceId: string };

/** What was just done and can be undone, for the toast: one undo per action, however many todos. */
export interface TodoUndo {
  kind:
    | 'added'
    | 'deleted'
    | 'deletedSeries'
    | 'skipped'
    | 'moved'
    | 'arranged'
    | 'done'
    | 'reopened'
    | 'starred'
    | 'unstarred';
  /** How many todos it changed. */
  count: number;
  /** The title of the first one, for "“Call vendor” deleted". */
  title: string;
  /** Where they went, for a move. */
  spaceId?: string;
  revert: () => Promise<unknown>;
}

export interface TodoActions {
  /** What was just done and can still be undone (a delete, a move, a bulk change). */
  lastUndo: TodoUndo | null;
  quickAdd: (text: string, remind?: boolean) => Promise<boolean>;
  /** Makes the tasks of a paste in the active Space, with one undo; resolves true when saved. */
  addMany: (tasks: NewTaskLine[], remind?: boolean) => Promise<boolean>;
  /** Turns steps into todos right after their todo; the undo deletes those and puts the steps back. */
  stepsToTasks: (steps: TodoStep[]) => Promise<boolean>;
  setDone: (todo: Todo, done: boolean) => void;
  /** Marks a todo as up next, blocked or starred, or clears the mark. */
  setFlag: (todo: Todo, flag: TodoFlag, on: boolean) => void;
  /** Pushes a todo to tomorrow or next Monday. */
  postpone: (todo: Todo, preset: Postpone) => void;
  /** Moves the overdue todos of the active Space to today; resolves to how many moved. */
  carryOver: () => Promise<number>;
  /**
   * Saves the edited fields of a todo (for this occurrence and the next ones when `fields.scope`
   * says so) and its new repeat rule, if any; resolves true when it was saved.
   */
  update: (todo: Todo, fields: TodoFields) => Promise<boolean>;
  /** "Skip this one" for an occurrence of a repeat series, with an undo (D-072). */
  skip: (todo: Todo) => void;
  /** Puts a todo right after another one (`null` = first); only the Open view can be reordered. */
  move: (todo: Todo, after: string | null) => void;
  /**
   * Makes `shown` (the list with `moved` at its new place) the person's own order, with an undo. `back` runs when that
   * is undone or refused, to show the list as it was (D-150).
   */
  arrange: (shown: readonly Todo[], moved: Todo, back: () => void) => void;
  remove: (todo: Todo) => void;
  /** A copy right under the todo; resolves to it (to focus it), or null when it failed. */
  duplicate: (todo: Todo) => Promise<Todo | null>;
  /** One change to several todos (or one), with a single undo. Resolves true when it was saved. */
  bulk: (todos: readonly Todo[], change: BulkChange) => Promise<boolean>;
  /** Undoes `lastUndo`. */
  undo: () => void;
}

/** The request for a change, and the toast kind it makes. */
function requestOf(ids: string[], change: BulkChange): [TodoBulk, TodoUndo['kind']] {
  switch (change.kind) {
    case 'done':
      return [{ action: 'setDone', ids, done: change.done }, change.done ? 'done' : 'reopened'];
    case 'starred':
      return [
        { action: 'setStarred', ids, starred: change.starred },
        change.starred ? 'starred' : 'unstarred',
      ];
    case 'delete':
      return [{ action: 'delete', ids }, 'deleted'];
    case 'move':
      return [{ action: 'move', ids, spaceId: change.spaceId }, 'moved'];
  }
}

/** The change that puts `before` (the todos as they were) back. */
function revertOf(before: Todo[], change: BulkChange): TodoBulk {
  const ids = before.map((todo) => todo.id);
  switch (change.kind) {
    case 'done':
      return { action: 'setDone', ids, done: !change.done };
    case 'starred':
      return { action: 'setStarred', ids, starred: !change.starred };
    case 'delete':
      return { action: 'restore', ids };
    case 'move':
      return {
        action: 'place',
        places: before.map(({ id, spaceId, position }) => ({ id, spaceId, position })),
      };
  }
}

/** The list as it looks right after the change, before the backend answers. */
function applied(current: Todo[], ids: Set<string>, change: BulkChange): Todo[] {
  switch (change.kind) {
    case 'done':
      return current.map((item) =>
        ids.has(item.id)
          ? { ...item, doneAt: change.done ? (item.doneAt ?? Date.now()) : null }
          : item,
      );
    case 'starred':
      return current.map((item) =>
        ids.has(item.id) ? { ...item, starred: change.starred } : item,
      );
    default:
      // Deleted or moved to another Space: gone from this list.
      return current.filter((item) => !ids.has(item.id));
  }
}

/**
 * What can be done to a todo. Changes that must feel instant (check, move, delete) update the list
 * first and reload the truth if the backend refuses; the others wait for the backend.
 */
export function useTodoActions({
  api,
  activeSpaceId,
  setTodos,
  setError,
  reload,
}: TodoActionsDeps): TodoActions {
  const undoOffer = useUndoOffer<TodoUndo>();

  const failed = useCallback(
    (failure: unknown) => {
      setError(toUiError(failure));
      reload();
    },
    [setError, reload],
  );

  const quickAdd = useCallback(
    async (text: string, remind?: boolean) => {
      const space = activeSpaceId();
      if (!space) return false;
      try {
        await api.todosQuickAdd(space, text, remind);
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, activeSpaceId, setError],
  );

  const addMany = useCallback(
    async (tasks: NewTaskLine[], remind?: boolean) => {
      const space = activeSpaceId();
      if (!space || tasks.length === 0) return false;
      try {
        const made = await api.todosCreateMany(space, tasks, remind);
        setError(null);
        if (made.length > 0) {
          const ids = made.map((todo) => todo.id);
          undoOffer.offer({
            kind: 'added',
            count: made.length,
            title: made[0]?.title ?? '',
            // Undo deletes them like any delete, so they are also in Recently deleted for a while.
            revert: () => api.todosBulk({ action: 'delete', ids }),
          });
        }
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, activeSpaceId, setError, undoOffer],
  );

  const stepsToTasks = useCallback(
    async (steps: TodoStep[]) => {
      if (steps.length === 0) return false;
      try {
        const made = await api.stepsToTasks(steps.map((step) => step.id));
        setError(null);
        if (made.length > 0) {
          const ids = made.map((todo) => todo.id);
          undoOffer.offer({
            kind: 'added',
            count: made.length,
            title: made[0]?.title ?? '',
            revert: async () => {
              await api.todosBulk({ action: 'delete', ids });
              await api.stepsRestore(steps);
            },
          });
        }
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, setError, undoOffer],
  );

  const setDone = useCallback(
    (todo: Todo, done: boolean) => {
      setTodos((current) =>
        current.map((item) =>
          item.id === todo.id ? { ...item, doneAt: done ? Date.now() : null } : item,
        ),
      );
      api.todosSetDone(todo.id, done).catch(failed);
    },
    [api, setTodos, failed],
  );

  const setFlag = useCallback(
    (todo: Todo, flag: TodoFlag, on: boolean) => {
      setTodos((current) =>
        current.map((item) => (item.id === todo.id ? { ...item, [flag]: on } : item)),
      );
      api.todosSetFlags(todo.id, { [flag]: on }).catch(failed);
    },
    [api, setTodos, failed],
  );

  const postpone = useCallback(
    (todo: Todo, preset: Postpone) => {
      // The change event reloads the list; a refusal reloads it too, so nothing stays wrong.
      api.todosPostpone(todo.id, preset).catch(failed);
    },
    [api, failed],
  );

  const carryOver = useCallback(async () => {
    try {
      const moved = await api.todosCarryOver(activeSpaceId() ?? undefined);
      setError(null);
      return moved.length;
    } catch (failure) {
      setError(toUiError(failure));
      return 0;
    }
  }, [api, activeSpaceId, setError]);

  const update = useCallback(
    async (todo: Todo, fields: TodoFields) => {
      try {
        const dueDate = fields.dueDate || null;
        const patch = {
          title: fields.title,
          notes: fields.notes,
          clearDue: dueDate === null,
          dueDate,
          dueTime: dueDate ? fields.dueTime || null : null,
        };
        await (fields.scope === 'series'
          ? api.todosUpdateSeries(todo.id, patch)
          : api.todosUpdate(todo.id, patch));
        // After the fields: a new rule moves the todo to the rule's first date.
        if (fields.repeat !== undefined) await api.todosSetRepeat(todo.id, fields.repeat);
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, setError],
  );

  const move = useCallback(
    (todo: Todo, after: string | null) => {
      setTodos((current) => reordered(current, todo.id, after));
      api.todosMove(todo.id, after ?? undefined).catch(failed);
    },
    [api, setTodos, failed],
  );

  const arrange = useCallback(
    (shown: readonly Todo[], moved: Todo, back: () => void) => {
      const places = placesInOrder(shown);
      const positions = new Map(places.map((place) => [place.id, place.position]));
      const placed = shown
        .filter((todo) => todo.doneAt === null)
        .map((todo) => ({ ...todo, position: positions.get(todo.id) ?? todo.position }));
      const ids = new Set(placed.map((todo) => todo.id));
      setTodos((current) => [...placed, ...current.filter((todo) => !ids.has(todo.id))]);
      api
        .todosBulk({ action: 'place', places })
        .then((before) => {
          setError(null);
          const was = before.map(({ id, spaceId, position }) => ({ id, spaceId, position }));
          undoOffer.offer({
            kind: 'arranged',
            count: 1,
            title: moved.title,
            revert: () => {
              back();
              return api.todosBulk({ action: 'place', places: was });
            },
          });
        })
        .catch((failure: unknown) => {
          back();
          failed(failure);
        });
    },
    [api, setTodos, setError, failed, undoOffer],
  );

  const skip = useCallback(
    (todo: Todo) => {
      setTodos((current) => current.filter((item) => item.id !== todo.id));
      api
        .todosSkip(todo.id)
        .then((skipped) =>
          undoOffer.offer({
            kind: 'skipped',
            count: 1,
            title: todo.title,
            revert: () => api.todosUnskip(skipped.skipped.id, skipped.next?.id ?? null),
          }),
        )
        .catch(failed);
    },
    [api, setTodos, failed, undoOffer],
  );

  const remove = useCallback(
    (todo: Todo) => {
      setTodos((current) => current.filter((item) => item.id !== todo.id));
      api
        .todosDelete(todo.id)
        .then(() =>
          undoOffer.offer({
            // The open occurrence of a series takes the series along (D-072).
            kind: todo.seriesId && todo.doneAt === null ? 'deletedSeries' : 'deleted',
            count: 1,
            title: todo.title,
            revert: () => api.todosRestore(todo.id),
          }),
        )
        .catch(failed);
    },
    [api, setTodos, failed, undoOffer],
  );

  const duplicate = useCallback(
    async (todo: Todo) => {
      try {
        const copy = await api.todosDuplicate(todo.id);
        // Shown at once under the original; the change event brings the truth right after.
        setTodos((current) => {
          const at = current.findIndex((item) => item.id === todo.id);
          return at < 0
            ? [...current, copy]
            : [...current.slice(0, at + 1), copy, ...current.slice(at + 1)];
        });
        setError(null);
        return copy;
      } catch (failure) {
        setError(toUiError(failure));
        return null;
      }
    },
    [api, setTodos, setError],
  );

  const bulk = useCallback(
    async (todos: readonly Todo[], change: BulkChange) => {
      if (todos.length === 0) return true;
      const ids = todos.map((todo) => todo.id);
      const [request, kind] = requestOf(ids, change);
      setTodos((current) => applied(current, new Set(ids), change));
      try {
        const before = await api.todosBulk(request);
        setError(null);
        if (before.length > 0) {
          const revert = revertOf(before, change);
          undoOffer.offer({
            kind,
            count: before.length,
            title: before[0]?.title ?? '',
            spaceId: change.kind === 'move' ? change.spaceId : undefined,
            revert: () => api.todosBulk(revert),
          });
        }
        return true;
      } catch (failure) {
        failed(failure);
        return false;
      }
    },
    [api, setTodos, setError, failed, undoOffer],
  );

  const undo = useCallback(() => {
    const offered = undoOffer.offered;
    if (!offered) return;
    undoOffer.clear();
    offered.revert().catch((failure: unknown) => setError(toUiError(failure)));
  }, [undoOffer, setError]);

  return {
    lastUndo: undoOffer.offered,
    quickAdd,
    addMany,
    stepsToTasks,
    setDone,
    setFlag,
    postpone,
    carryOver,
    update,
    move,
    arrange,
    remove,
    skip,
    duplicate,
    bulk,
    undo,
  };
}
