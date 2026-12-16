import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { StrikeText } from '@/components/ui/StrikeText';
import type { ReminderDraft } from '@/features/reminders/draft';
import type { Postpone, Reminder, Todo } from '@/lib/ipc/data';
import { usePanelSize } from '@/features/panel/panelSize';
import { formatDue, type LocalNow } from './due';
import { TodoEditor, type TodoFields } from './TodoEditor';

/** What a row needs to be moved: by keyboard (Alt+Up, Alt+Down) or by dragging. */
export interface RowReorder {
  dragging: boolean;
  /** Where the dragged todo would land relative to this row, while the pointer is over it. */
  dropEdge: 'before' | 'after' | null;
  /** Just moved: plays a short settle animation. */
  landed: boolean;
  onKeyMove: (direction: -1 | 1) => void;
  onDragStart: () => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

interface TodoRowProps {
  todo: Todo;
  /** The reminder of this todo, if it has one. */
  reminder?: Reminder;
  now: LocalNow;
  onToggle: (done: boolean) => void;
  onDelete: () => void;
  /** Marks the todo up next or blocked (the check-in reads both); absent for a todo that is done. */
  onFlag?: (flag: 'upNext' | 'blocked', on: boolean) => void;
  /** Pushes the todo to tomorrow or next Monday; absent for a todo that is done. */
  onPostpone?: (preset: Postpone) => void;
  /** Saves an edit and the reminder; resolves true when it was saved. */
  onSave: (fields: TodoFields, reminder: ReminderDraft | null) => Promise<boolean>;
  /** Absent when the list cannot be reordered (other views) or the todo is done. */
  reorder?: RowReorder;
}

/** One todo: checkbox, title (a click opens it to edit) that gets struck through, due label, and a delete button on hover. */
export function TodoRow({
  todo,
  reminder,
  now,
  onToggle,
  onDelete,
  onPostpone,
  onFlag,
  onSave,
  reorder,
}: TodoRowProps) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const narrow = usePanelSize() === 'narrow';
  const done = todo.doneAt !== null;
  const due = done ? null : formatDue(todo.dueDate, todo.dueTime, now, i18n.language);

  const onTitleKeyDown = (event: KeyboardEvent) => {
    // Alt+Right: tomorrow. Alt+Shift+Right: next Monday.
    if (onPostpone && event.altKey && event.key === 'ArrowRight') {
      event.preventDefault();
      onPostpone(event.shiftKey ? 'next_week' : 'tomorrow');
      return;
    }
    if (!reorder || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      reorder.onKeyMove(event.key === 'ArrowUp' ? -1 : 1);
    }
  };

  const titleButton = (
    <button
      type="button"
      onClick={() => setEditing(true)}
      onKeyDown={onTitleKeyDown}
      data-todo-title={todo.id}
      aria-keyshortcuts={
        [
          reorder && 'Alt+ArrowUp Alt+ArrowDown',
          onPostpone && 'Alt+ArrowRight Alt+Shift+ArrowRight',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      aria-label={t('todos.edit.open', { title: todo.title })}
      title={t('todos.edit.openTip')}
      className={`min-w-0 truncate text-left text-[14px] ${narrow ? 'w-full' : 'flex-1'}`}
    >
      <StrikeText done={done}>{todo.title}</StrikeText>
    </button>
  );
  const reminderLabel =
    !done && reminder
      ? formatDue(reminder.date, reminder.time, now, i18n.language)?.text
      : undefined;
  const sameMoment =
    reminder !== undefined && reminder.date === todo.dueDate && reminder.time === todo.dueTime;
  const reminderChip = reminderLabel && (
    <span
      title={t('reminders.on', { when: reminderLabel })}
      className="text-ink-2 flex shrink-0 items-center gap-1 font-mono text-[11px]"
    >
      <Icon name="bell" size="sm" />
      <span className="sr-only">{t('reminders.on', { when: reminderLabel })}</span>
      {/* The same moment as the due label: the bell alone says it. */}
      {sameMoment ? null : <span aria-hidden="true">{reminderLabel}</span>}
    </span>
  );
  const duePill = due && (
    <span
      className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
        due.overdue ? 'bg-clay-soft text-clay-text' : 'bg-sunken text-ink-2'
      }`}
    >
      {due.text}
    </span>
  );

  if (editing) {
    return (
      <TodoEditor
        todo={todo}
        reminder={reminder ?? null}
        now={now}
        onCancel={() => setEditing(false)}
        onSave={async (fields, draft) => {
          const saved = await onSave(fields, draft);
          if (saved) setEditing(false);
          return saved;
        }}
      />
    );
  }

  return (
    <li
      draggable={reorder !== undefined}
      onDragStart={reorder?.onDragStart}
      onDragOver={reorder?.onDragOver}
      onDrop={reorder?.onDrop}
      onDragEnd={reorder?.onDragEnd}
      data-drop-edge={reorder?.dropEdge ?? undefined}
      data-landed={reorder?.landed ? '' : undefined}
      className={`group bg-card border-line relative flex items-center gap-3 rounded-lg border px-3 transition-[opacity,transform] duration-150 ${
        narrow ? 'min-h-12 py-2' : 'h-12'
      } ${
        reorder ? 'cursor-grab active:cursor-grabbing' : ''
      } ${reorder?.dragging ? 'scale-[0.98] opacity-50' : ''} ${reorder?.landed ? 'row-landed' : ''}`}
    >
      {reorder?.dropEdge && (
        <span
          aria-hidden="true"
          className={`bg-clay pointer-events-none absolute right-2 left-2 h-0.5 rounded-full ${
            reorder.dropEdge === 'before' ? '-top-[5px]' : '-bottom-[5px]'
          }`}
        />
      )}
      <Checkbox label={todo.title} checked={done} onChange={onToggle} />
      {narrow ? (
        // Little room: the due label goes under the title instead of squeezing it.
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          {titleButton}
          <div className="flex flex-wrap items-center gap-2">
            {duePill}
            {reminderChip}
          </div>
        </div>
      ) : (
        <>
          {titleButton}
          {duePill}
          {reminderChip}
        </>
      )}
      {onFlag && !done && (
        <>
          <IconButton
            icon="star"
            size="sm"
            label={t(todo.upNext ? 'todos.flag.upNextOff' : 'todos.flag.upNextOn', {
              title: todo.title,
            })}
            pressed={todo.upNext}
            revealOnHover={!todo.upNext}
            onClick={() => onFlag('upNext', !todo.upNext)}
          />
          <IconButton
            icon="blocked"
            size="sm"
            label={t(todo.blocked ? 'todos.flag.blockedOff' : 'todos.flag.blockedOn', {
              title: todo.title,
            })}
            pressed={todo.blocked}
            revealOnHover={!todo.blocked}
            onClick={() => onFlag('blocked', !todo.blocked)}
          />
        </>
      )}
      {onPostpone && !done && (
        <IconButton
          icon="arrowRight"
          size="sm"
          label={t('todos.postpone.tomorrow', { title: todo.title })}
          tip={t('todos.postpone.tip')}
          revealOnHover
          onClick={() => onPostpone('tomorrow')}
        />
      )}
      <IconButton
        icon="close"
        size="sm"
        label={t('todos.delete', { title: todo.title })}
        tip={t('todos.deleteTip')}
        revealOnHover
        onClick={onDelete}
      />
    </li>
  );
}
