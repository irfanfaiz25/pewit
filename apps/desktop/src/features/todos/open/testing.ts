import type {
  DataApi,
  Reminder,
  SeriesRule,
  Todo,
  TodoPatch,
  TodoSnapshot,
  TodoStep,
} from '@/lib/ipc/data';

export const aTodo = (patch: Partial<Todo> = {}): Todo => ({
  id: 't1',
  spaceId: 's1',
  title: 'Water the plants',
  notes: '',
  doneAt: null,
  dueDate: null,
  dueTime: null,
  upNext: false,
  blocked: false,
  starred: false,
  seriesId: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

export const aStep = (id: string, title = id, done = false): TodoStep => ({
  id,
  todoId: 't1',
  title,
  doneAt: done ? 1 : null,
  position: 1024,
  createdAt: 0,
  updatedAt: 0,
});

export const aSnapshot = (patch: Partial<TodoSnapshot> = {}): TodoSnapshot => ({
  todo: aTodo(),
  series: null,
  steps: [],
  reminder: null,
  takenAt: 0,
  ...patch,
});

const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * One todo in memory that answers like Rust does, for the tests of the open todo and its page in a browser. `now` is what is
 * stored; `calls` are the changes that were asked for, in order.
 */
export function todoStore(start: TodoSnapshot, today = '2026-12-31') {
  let now = start;
  const calls: [string, ...unknown[]][] = [];
  const listeners = new Set<() => void>();
  const said = () => listeners.forEach((listener) => listener());
  const change = <T>(name: string, args: unknown[], next: TodoSnapshot, answer: T): Promise<T> => {
    calls.push([name, ...args]);
    now = next;
    said();
    return Promise.resolve(answer);
  };
  const steps = (next: TodoStep[]) => ({ ...now, steps: next });
  const patched = (patch: TodoPatch): Todo => ({
    ...now.todo,
    title: (patch.title ?? now.todo.title).trim(),
    notes: patch.notes ?? now.todo.notes,
    ...(patch.clearDue
      ? { dueDate: null, dueTime: null }
      : patch.dueDate
        ? { dueDate: patch.dueDate, dueTime: patch.dueTime ?? null }
        : {}),
  });
  let made = 0;
  const api = {
    onChanged: (listener: () => void) => {
      listeners.add(listener);
      return Promise.resolve(() => listeners.delete(listener));
    },
    todosSnapshot: () => Promise.resolve(now),
    todosRestoreEdit: (snapshot: TodoSnapshot) =>
      change('todosRestoreEdit', [snapshot], snapshot, snapshot),
    todosUpdate: (id: string, patch: TodoPatch) => {
      const todo = patched(patch);
      return change('todosUpdate', [id, patch], { ...now, todo }, todo);
    },
    todosUpdateSeries: (id: string, patch: TodoPatch) => {
      const todo = patched(patch);
      const { title, notes, dueTime } = todo;
      const series = now.series && { ...now.series, title, notes, dueTime };
      return change('todosUpdateSeries', [id, patch], { ...now, todo, series }, todo);
    },
    todosSetRepeat: (id: string, rule: SeriesRule | null) => {
      const { title, notes, dueTime, spaceId } = now.todo;
      const base = now.series ?? {
        id: 'series',
        title,
        notes,
        dueTime,
        spaceId,
        createdAt: 0,
        updatedAt: 0,
      };
      const series = rule && { ...base, rule };
      const todo = { ...now.todo, seriesId: series?.id ?? null };
      return change('todosSetRepeat', [id, rule], { ...now, todo, series }, todo);
    },
    todosSetDone: (id: string, done: boolean) => {
      const todo = { ...now.todo, doneAt: done ? 1 : null };
      return change('todosSetDone', [id, done], { ...now, todo }, todo);
    },
    todosParse: (text: string) => {
      const days = { 'x today': 0, 'x tomorrow': 1, 'x in 7 days': 7 }[text];
      const monday = 7 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7);
      return Promise.resolve({
        title: 'x',
        dueDate: plusDays(today, days ?? monday),
        dueTime: null,
        remind: false,
      });
    },
    remindersList: () => Promise.resolve(now.reminder ? [now.reminder] : []),
    remindersCreate: (reminder: Partial<Reminder>) => {
      const next = { id: 'r1', state: 'scheduled', dueAt: 0, ...reminder } as Reminder;
      return change('remindersCreate', [reminder], { ...now, reminder: next }, next);
    },
    remindersUpdate: (id: string, patch: Partial<Reminder>) => {
      const next = { ...now.reminder, ...patch } as Reminder;
      return change('remindersUpdate', [id, patch], { ...now, reminder: next }, next);
    },
    remindersDelete: (id: string) =>
      change('remindersDelete', [id], { ...now, reminder: null }, now.reminder),
    stepsList: () => Promise.resolve(now.steps),
    stepsAdd: (_: string, title: string) => {
      const step = aStep(`new${++made}`, title.trim());
      return change('stepsAdd', [title], steps([...now.steps, step]), step);
    },
    stepsRename: (id: string, title: string) => {
      const next = now.steps.map((step) =>
        step.id === id ? { ...step, title: title.trim() } : step,
      );
      return change(
        'stepsRename',
        [id, title],
        steps(next),
        next.find((step) => step.id === id),
      );
    },
    stepsSetDone: (id: string, done: boolean) => {
      const next = now.steps.map((step) =>
        step.id === id ? { ...step, doneAt: done ? 1 : null } : step,
      );
      return change(
        'stepsSetDone',
        [id, done],
        steps(next),
        next.find((step) => step.id === id),
      );
    },
    stepsReorder: (_: string, order: string[]) => {
      const next = order.flatMap((id) => now.steps.find((step) => step.id === id) ?? []);
      return change('stepsReorder', [order], steps(next), next);
    },
    stepsDelete: (id: string) =>
      change(
        'stepsDelete',
        [id],
        steps(now.steps.filter((step) => step.id !== id)),
        now.steps.find((step) => step.id === id),
      ),
    stepsRestore: (back: TodoStep[]) =>
      change('stepsRestore', [back], steps([...back, ...now.steps]), back),
  };
  return {
    api: api as unknown as DataApi,
    calls,
    now: () => now,
    /** An agent or another window changes it. */
    outside: (next: (now: TodoSnapshot) => TodoSnapshot) => {
      now = next(now);
      said();
    },
  };
}
