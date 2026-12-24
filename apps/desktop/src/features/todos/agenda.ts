import type { Todo } from '@/lib/ipc/data';
import type { PanelSize } from '@/features/panel/panelSize';
import { formatDue, formatTime, localDate, localTime, type LocalNow } from './due';
import type { TodoSort } from './sort';
import type { TodoListView } from './todoListing';

/**
 * How the rows stand (D-148), as pure rules. `agenda`: a time column and a rail of ticks, for a list in the order of
 * time; `columns`: the same column without the rail, for any other order; `lines`: the time after the title, where a
 * column does not fit.
 */
export type TodoLayout = 'agenda' | 'columns' | 'lines';

export function layoutOf(size: PanelSize, sort: TodoSort, view: TodoListView): TodoLayout {
  if (size !== 'wide') return 'lines';
  return sort === 'due' && view !== 'done' ? 'agenda' : 'columns';
}

/**
 * Where "now" stands in a list sorted by time: before the todo at this index (the list's end when all are late). Null
 * without anything due by today, as now would then stand next to nothing.
 */
export function nowIndex(todos: readonly Todo[], view: TodoListView, now: LocalNow): number | null {
  if (view !== 'open' && view !== 'today') return null;
  const open = todos.filter((todo) => todo.doneAt === null);
  if (!open.some((todo) => todo.dueDate !== null && todo.dueDate <= now.date)) return null;
  const coming = open.findIndex((todo) => !isLate(todo, now));
  return coming === -1 ? open.length : coming;
}

function isLate(todo: Todo, now: LocalNow): boolean {
  if (todo.dueDate === null) return false;
  if (todo.dueDate !== now.date) return todo.dueDate < now.date;
  return todo.dueTime !== null && todo.dueTime < now.time;
}

export type WhenState = 'late' | 'timed' | 'free' | 'done';

/** What the time column says. A time today stands alone: its place says the day. */
export function whenOf(
  todo: Todo,
  now: LocalNow,
  language: string,
): { text: string | null; state: WhenState } {
  if (todo.doneAt !== null) {
    const at = new Date(todo.doneAt);
    const done = formatDue(localDate(at), localTime(at), now, language);
    return { text: done?.text ?? null, state: 'done' };
  }
  const due = formatDue(todo.dueDate, todo.dueTime, now, language);
  if (!due) return { text: null, state: 'free' };
  const today = todo.dueDate === now.date && todo.dueTime !== null;
  return {
    text: today && todo.dueTime !== null ? formatTime(todo.dueTime, language) : due.text,
    state: due.overdue ? 'late' : 'timed',
  };
}
