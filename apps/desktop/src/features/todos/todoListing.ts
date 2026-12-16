import type { Todo } from '@/lib/ipc/data';
import { visibleTodos } from './due';

/**
 * The lists a Space's todos can be seen as. `open` is shown as "All Tasks": every open todo of the
 * Space (its key stays `open`, which remembered sorts use). Each view but Done also keeps what was
 * completed in the last day, unless its completed todos are hidden.
 */
export const TODO_VIEWS = ['open', 'today', 'upcoming', 'done'] as const;
export type TodoListView = (typeof TODO_VIEWS)[number];

/** What to ask the backend for, so each view is answered by the database and not by the screen. */
export function listOptions(spaceId: string, view: TodoListView) {
  switch (view) {
    case 'today':
    case 'upcoming':
      // Completed ones come too, so they can be shown or counted; hiding is up to the screen.
      return { spaceId, view, includeDone: true };
    default:
      return { spaceId, view: 'all' as const, includeDone: true };
  }
}

/** Views whose completed todos can be hidden (Done is nothing but completed ones). */
export function canHideDone(view: TodoListView): boolean {
  return view !== 'done';
}

/** The todos to show for a view; the others hide what was completed more than a day ago. */
export function shownTodos(todos: Todo[], view: TodoListView, nowMs: number): Todo[] {
  if (view === 'done') {
    return todos
      .filter((todo) => todo.doneAt !== null)
      .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  }
  return visibleTodos(todos, nowMs);
}
