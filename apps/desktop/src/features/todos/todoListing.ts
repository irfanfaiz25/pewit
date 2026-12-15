import type { Todo } from '@/lib/ipc/data';
import { visibleTodos } from './due';

/** The lists a Space's todos can be seen as. `open` also keeps what was completed in the last day. */
export const TODO_VIEWS = ['open', 'today', 'upcoming', 'done'] as const;
export type TodoListView = (typeof TODO_VIEWS)[number];

/** What to ask the backend for, so each view is answered by the database and not by the screen. */
export function listOptions(spaceId: string, view: TodoListView) {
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
