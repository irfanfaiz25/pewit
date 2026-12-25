import type { Todo } from '@/lib/ipc/data';
import type { TodoPlace } from '@/lib/ipc/generated/TodoPlace';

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

/** The index a todo has once it stands right after `after` (or first); the other way around from `moveAfter`. */
export function indexAfter(todos: readonly Todo[], id: string, after: string | null): number {
  const rest = todos.filter((todo) => todo.id !== id);
  return after === null ? 0 : rest.findIndex((todo) => todo.id === after) + 1;
}

/**
 * The places that make the open todos of a list, as they are shown, the person's own order. They share out the positions they
 * already have, so a todo that is not in the list keeps its place among them. Only the todos that change are named.
 */
export function placesInOrder(shown: readonly Todo[]): TodoPlace[] {
  const open = shown.filter((todo) => todo.doneAt === null);
  const free = open.map((todo) => todo.position).sort((a, b) => a - b);
  let last = Number.NEGATIVE_INFINITY;
  const places: TodoPlace[] = [];
  open.forEach((todo, index) => {
    const position = Math.max(free[index] ?? 0, last + 1);
    last = position;
    if (position !== todo.position) places.push({ id: todo.id, spaceId: todo.spaceId, position });
  });
  return places;
}
