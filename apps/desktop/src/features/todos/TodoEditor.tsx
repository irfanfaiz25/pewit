import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ReminderField } from '@/features/reminders/ReminderField';
import { draftOf, isComplete, type ReminderDraft } from '@/features/reminders/draft';
import type { DataApi, Reminder, Todo, TodoStep } from '@/lib/ipc/data';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { LocalNow } from './due';
import { StepsEditor } from './StepsEditor';

/** What the editor hands back. An empty date means "no due date". */
export interface TodoFields {
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string;
}

interface TodoEditorProps {
  todo: Todo;
  /** The reminder of this todo, if it has one. */
  reminder: Reminder | null;
  now: LocalNow;
  /** Saves the edit and the reminder (`null` = none); resolves true when it was saved. */
  onSave: (fields: TodoFields, reminder: ReminderDraft | null) => Promise<boolean>;
  onCancel: () => void;
  /** Shows the steps of the todo (saved as they change); absent where steps are not offered. */
  api?: DataApi;
  /** Every step was just ticked while the todo is open. */
  onAllStepsDone?: () => void;
  /** Turns steps into todos, with an undo. */
  onStepsToTasks?: (steps: TodoStep[]) => Promise<boolean>;
}

const FIELD =
  'bg-sunken text-ink border-line focus-visible:border-clay h-7 rounded-md border px-2 text-[12px] outline-none disabled:opacity-50';

/** The open form of a todo: title, notes, its steps, and a due date with an optional time. */
export function TodoEditor({
  todo,
  reminder,
  now,
  onSave,
  onCancel,
  api,
  onAllStepsDone,
  onStepsToTasks,
}: TodoEditorProps) {
  const { t } = useTranslation();
  const [fields, setFields] = useState<TodoFields>({
    title: todo.title,
    notes: todo.notes,
    dueDate: todo.dueDate ?? '',
    dueTime: todo.dueTime ?? '',
  });
  const [draft, setDraft] = useState<ReminderDraft | null>(reminder ? draftOf(reminder) : null);
  const [saving, setSaving] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);

  useEffect(() => titleInput.current?.focus(), []);

  const set = (patch: Partial<TodoFields>) => setFields((current) => ({ ...current, ...patch }));
  const canSave = fields.title.trim() !== '' && (!draft || isComplete(draft)) && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    const saved = await onSave(
      {
        ...fields,
        // A time only means something on a date.
        dueTime: fields.dueDate ? fields.dueTime : '',
      },
      draft,
    );
    if (!saved) setSaving(false);
  };

  // Esc cancels even when the focus left the editor's fields (a click on its empty space).
  useEscapeLayer(onCancel);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onCancel();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <li className="field bg-card border-line flex flex-col gap-2 rounded-lg border p-3">
      <input
        ref={titleInput}
        value={fields.title}
        maxLength={500}
        onChange={(event) => set({ title: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            void save();
          } else {
            onKeyDown(event);
          }
        }}
        aria-label={t('todos.edit.title')}
        className="text-ink bg-transparent text-[14px] font-semibold outline-none"
      />
      <textarea
        value={fields.notes}
        onChange={(event) => set({ notes: event.target.value })}
        onKeyDown={onKeyDown}
        aria-label={t('todos.edit.notes')}
        placeholder={t('todos.edit.notesPlaceholder')}
        rows={2}
        className="text-ink placeholder:text-ink-3 resize-none bg-transparent text-[13px] outline-none"
      />
      {api && (
        <StepsEditor api={api} todo={todo} onAllDone={onAllStepsDone} onToTasks={onStepsToTasks} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={fields.dueDate}
          onChange={(event) => set({ dueDate: event.target.value })}
          onKeyDown={onKeyDown}
          aria-label={t('todos.edit.date')}
          className={FIELD}
        />
        <input
          type="time"
          value={fields.dueTime}
          disabled={!fields.dueDate}
          onChange={(event) => set({ dueTime: event.target.value })}
          onKeyDown={onKeyDown}
          aria-label={t('todos.edit.time')}
          className={FIELD}
        />
        {fields.dueDate && (
          <button
            type="button"
            onClick={() => set({ dueDate: '', dueTime: '' })}
            className="text-ink-2 hover:text-ink text-[12px]"
          >
            {t('todos.edit.clearDue')}
          </button>
        )}
      </div>
      <ReminderField
        draft={draft}
        onChange={setDraft}
        now={now}
        due={{ date: fields.dueDate || null, time: fields.dueTime || null }}
        onKeyDown={onKeyDown}
      />
      <div className="flex items-center justify-between">
        <span className="text-ink-3 font-mono text-[10px]">{t('todos.edit.hint')}</span>
        <span className="flex gap-3 text-[12px]">
          <button type="button" onClick={onCancel} className="text-ink-2 hover:text-ink">
            {t('todos.edit.cancel')}
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void save()}
            className="text-clay-text font-semibold disabled:opacity-50"
          >
            {t('todos.edit.save')}
          </button>
        </span>
      </div>
    </li>
  );
}
