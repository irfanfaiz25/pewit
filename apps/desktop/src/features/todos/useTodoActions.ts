import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { UNDO_MS } from '@/features/data/undo';
import { toUiError, type DataApi, type Todo, type UiError } from '@/lib/ipc/data';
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
  quickAdd: (text: string) => Promise<boolean>;
  setDone: (todo: Todo, done: boolean) => void;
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
  const [lastDeleted, setLastDeleted] = useState<Todo | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const failed = useCallback(
    (failure: unknown) => {
      setError(toUiError(failure));
      reload();
    },
    [setError, reload],
  );

  const quickAdd = useCallback(
    async (text: string) => {
      const space = activeSpaceId();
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
        .then(() => {
          setLastDeleted(todo);
          clearTimeout(undoTimer.current);
          undoTimer.current = setTimeout(() => setLastDeleted(null), UNDO_MS);
        })
        .catch(failed);
    },
    [api, setTodos, failed],
  );

  const undoDelete = useCallback(() => {
    const todo = lastDeleted;
    if (!todo) return;
    clearTimeout(undoTimer.current);
    setLastDeleted(null);
    api.todosRestore(todo.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, lastDeleted, setError]);

  return { lastDeleted, quickAdd, setDone, update, move, remove, undoDelete };
}
