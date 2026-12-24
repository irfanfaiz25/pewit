import type { Todo } from '@/lib/ipc/data';
import type { TodoSort } from '@/lib/ipc/generated/TodoSort';
import type { TodoListView } from './todoListing';

export type { TodoSort };

/** The sorts, in the order the menu shows them. */
export const TODO_SORTS: readonly TodoSort[] = [
  'due',
  'manual',
  'starred',
  'alphabetical',
  'created',
];

/** The order of a list nobody sorted: by time (D-148); in Done, the last completed first (as it is read). */
export function defaultSort(view: TodoListView): TodoSort {
  return view === 'done' ? 'manual' : 'due';
}

/** The key a sort is remembered under in Rust: one per Space and view. */
export function sortKey(spaceId: string, view: TodoListView): string {
  return `${spaceId}/${view}`;
}

/** Due date first, then time; a todo without a time comes after the timed ones of its day. */
function byDue(a: Todo, b: Todo): number {
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  if (a.dueTime === b.dueTime) return 0;
  if (a.dueTime === null) return 1;
  if (b.dueTime === null) return -1;
  return a.dueTime < b.dueTime ? -1 : 1;
}

function comparator(sort: TodoSort, locale: string): ((a: Todo, b: Todo) => number) | null {
  switch (sort) {
    case 'starred':
      return (a, b) => Number(b.starred) - Number(a.starred);
    case 'alphabetical': {
      // Locale-aware, case- and accent-insensitive, and "Task 2" before "Task 10".
      const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
      return (a, b) => collator.compare(a.title, b.title);
    }
    case 'due':
      return byDue;
    case 'created':
      return (a, b) => b.createdAt - a.createdAt;
    default:
      return null;
  }
}

/**
 * The todos in the chosen order. The list comes in the order the database gives (the user's own
 * order, or by date in Today and Upcoming); a sort is stable, so ties keep that order. Completed
 * todos stay below the open ones whatever the sort, as they do in the manual order.
 */
export function sortTodos(todos: readonly Todo[], sort: TodoSort, locale: string): Todo[] {
  const compare = comparator(sort, locale);
  if (!compare) return [...todos];
  return [...todos].sort((a, b) => {
    const done = Number(a.doneAt !== null) - Number(b.doneAt !== null);
    return done !== 0 ? done : compare(a, b);
  });
}

/** Only the starred todos when the filter is on. */
export function filterTodos(todos: readonly Todo[], starredOnly: boolean): Todo[] {
  return starredOnly ? todos.filter((todo) => todo.starred) : [...todos];
}
