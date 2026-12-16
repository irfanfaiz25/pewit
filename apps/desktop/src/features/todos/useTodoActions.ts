import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import { toUiError, type DataApi, type Postpone, type Todo, type UiError } from '@/lib/ipc/data';
import { reordered } from './reorder';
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

export interface TodoActions {
  /** The todo that was just deleted and can still be brought back. */
  lastDeleted: Todo | null;
  quickAdd: (text: string, remind?: boolean) => Promise<boolean>;
  setDone: (todo: Todo, done: boolean) => void;
  /** Marks a todo as up next or blocked, or clears the mark. */
  setFlag: (todo: Todo, flag: 'upNext' | 'blocked', on: boolean) => void;
  /** Pushes a todo to tomorrow or next Monday. */
  postpone: (todo: Todo, preset: Postpone) => void;
  /** Moves the overdue todos of the active Space to today; resolves to how many moved. */
  carryOver: () => Promise<number>;
  /** Saves the edited fields of a todo; resolves true when it was saved. */
  update: (todo: Todo, fields: TodoFields) => Promise<boolean>;
  /** Puts a todo right after another one (`null` = first); only the Open view can be reordered. */
  move: (todo: Todo, after: string | null) => void;
  remove: (todo: Todo) => void;
  undoDelete: () => void;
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
  const undo = useUndoOffer<Todo>();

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
    (todo: Todo, flag: 'upNext' | 'blocked', on: boolean) => {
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
    [api, setError],
  );

  const move = useCallback(
    (todo: Todo, after: string | null) => {
      setTodos((current) => reordered(current, todo.id, after));
      api.todosMove(todo.id, after ?? undefined).catch(failed);
    },
    [api, setTodos, failed],
  );

  const remove = useCallback(
    (todo: Todo) => {
      setTodos((current) => current.filter((item) => item.id !== todo.id));
      api
        .todosDelete(todo.id)
        .then(() => undo.offer(todo))
        .catch(failed);
    },
    [api, setTodos, failed, undo],
  );

  const undoDelete = useCallback(() => {
    const todo = undo.offered;
    if (!todo) return;
    undo.clear();
    api.todosRestore(todo.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, undo, setError]);

  return {
    lastDeleted: undo.offered,
    quickAdd,
    setDone,
    setFlag,
    postpone,
    carryOver,
    update,
    move,
    remove,
    undoDelete,
  };
}
