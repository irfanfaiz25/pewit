import type { NewTaskLine, PastedLine } from '@/lib/ipc/data';

/** One row of the paste preview, as the user may have changed it. */
export interface PasteRow {
  key: string;
  /** The line as it will be read by quick add (its date and time count). */
  text: string;
  /** Indented in the source: a step of the task above. */
  step: boolean;
  /** Ticked in the preview: only these are made. */
  included: boolean;
  /** What quick add makes of `text`, for the chips; refreshed when the text is edited. */
  dueDate: string | null;
  dueTime: string | null;
}

/** "N tasks" (each line a task, indented lines its steps) or "1 task with N steps". */
export type PasteMode = 'tasks' | 'one';

/** The preview's rows for a paste: lines ticked in the source (`[x]`) start unticked. */
export function rowsOf(lines: readonly PastedLine[]): PasteRow[] {
  return lines.map((line, index) => ({
    key: `${index}`,
    text: line.text,
    step: line.step,
    included: !line.done,
    dueDate: line.dueDate,
    dueTime: line.dueTime,
  }));
}

/** The mode a paste starts in: indented lines suggest one task with steps only if all are. */
export function initialMode(rows: readonly PasteRow[]): PasteMode {
  const [first, ...rest] = rows;
  return first && rest.length > 0 && rest.every((row) => row.step) ? 'one' : 'tasks';
}

/**
 * What to make from the rows. Unticked rows and empty ones are left out. In "tasks" mode each
 * line is a task and an indented line is a step of the task above it; a step whose task is left
 * out becomes a task itself, so ticking a line always makes something. In "one" mode the first
 * line is the task and every other line one of its steps.
 */
export function plan(rows: readonly PasteRow[], mode: PasteMode): NewTaskLine[] {
  const kept = rows
    .filter((row) => row.included)
    .map((row) => ({ ...row, text: row.text.trim() }))
    .filter((row) => row.text !== '');
  if (mode === 'one') {
    const [first, ...rest] = kept;
    return first ? [{ text: first.text, steps: rest.map((row) => row.text) }] : [];
  }
  const tasks: NewTaskLine[] = [];
  let parentIncluded = false;
  for (const row of rows) {
    if (!row.step) parentIncluded = row.included && row.text.trim() !== '';
    const text = row.text.trim();
    if (!row.included || text === '') continue;
    const parent = tasks.at(-1);
    if (row.step && parentIncluded && parent) parent.steps.push(text);
    else tasks.push({ text, steps: [] });
  }
  return tasks;
}

/** How many tasks and steps a plan makes, for the button ("Add 3 tasks"). */
export function planSize(tasks: readonly NewTaskLine[]): { tasks: number; steps: number } {
  return {
    tasks: tasks.length,
    steps: tasks.reduce((sum, task) => sum + task.steps.length, 0),
  };
}

/** A paste put into the line as before: its lines joined with one space, other spaces kept. */
export function asOneLine(text: string): string {
  return text.replace(/^\s*[\r\n]+|[\r\n]+\s*$/g, '').replace(/[^\S\r\n]*[\r\n]+\s*/g, ' ');
}
