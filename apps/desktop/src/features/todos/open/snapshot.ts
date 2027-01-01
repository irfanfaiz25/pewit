import type { Todo, TodoPatch, TodoSnapshot } from '@/lib/ipc/data';

/** What of an open todo is saved by itself. The date and the time are one: a time without a date means nothing. */
export interface TodoWords {
  title: string;
  notes: string;
  due: TodoDue;
}

/** `YYYY-MM-DD` and `HH:MM`, both empty for no date. */
export interface TodoDue {
  date: string;
  time: string;
}

export type TodoPart = keyof TodoWords;
export const PARTS: readonly TodoPart[] = ['title', 'notes', 'due'];

export const wordsOf = (todo: Todo): TodoWords => ({
  title: todo.title,
  notes: todo.notes,
  due: { date: todo.dueDate ?? '', time: todo.dueTime ?? '' },
});

export const samePart = (part: TodoPart, a: TodoWords, b: TodoWords): boolean =>
  part === 'due' ? a.due.date === b.due.date && a.due.time === b.due.time : a[part] === b[part];

/** The request that saves these parts. */
export function patchOf(words: TodoWords, parts: readonly TodoPart[]): TodoPatch {
  const { date, time } = words.due;
  return {
    ...(parts.includes('title') ? { title: words.title } : {}),
    ...(parts.includes('notes') ? { notes: words.notes } : {}),
    ...(parts.includes('due') && date ? { dueDate: date, dueTime: time || null } : {}),
    clearDue: parts.includes('due') && !date,
  };
}

/** All an edit can change, as one text to compare. Whether the todo is done or starred is not part of it. */
function content({ todo, series, steps, reminder }: TodoSnapshot): string {
  return JSON.stringify([
    [todo.title, todo.notes, todo.dueDate, todo.dueTime],
    series && [series.id, series.title, series.notes, series.dueTime, series.rule],
    steps.map((step) => [step.id, step.title, step.doneAt !== null]),
    reminder && [reminder.date, reminder.time, reminder.repeat, reminder.repeatDays],
  ]);
}

export const sameContent = (a: TodoSnapshot, b: TodoSnapshot): boolean => content(a) === content(b);
