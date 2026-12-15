import type { Todo } from '@/lib/ipc/data';

/**
 * The todo a moved todo should go right after (`null` means first) so that it ends up at
 * `toIndex` of the list. Returns `undefined` when there is nothing to do: the todo is not in the
 * list, the place is outside it, or it is already there.
 */
export function moveAfter(todos: Todo[], id: string, toIndex: number): string | null | undefined {
  const from = todos.findIndex((todo) => todo.id === id);
  if (from < 0 || toIndex < 0 || toIndex >= todos.length || toIndex === from) return undefined;
  const without = todos.filter((todo) => todo.id !== id);
  return without[toIndex - 1]?.id ?? null;
}

/** The same list with the todo placed right after `after` (or first). */
export function reordered(todos: Todo[], id: string, after: string | null): Todo[] {
  const moving = todos.find((todo) => todo.id === id);
  if (!moving) return todos;
  const rest = todos.filter((todo) => todo.id !== id);
  const at = after === null ? 0 : rest.findIndex((todo) => todo.id === after) + 1;
  return [...rest.slice(0, at), moving, ...rest.slice(at)];
}
