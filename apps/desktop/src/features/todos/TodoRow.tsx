import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { StrikeText } from '@/components/ui/StrikeText';
import type { Todo } from '@/lib/ipc/data';
import { formatDue, type LocalNow } from './due';
import { TodoEditor, type TodoFields } from './TodoEditor';

/** What a row needs to be moved: by keyboard (Alt+Up, Alt+Down) or by dragging. */
export interface RowReorder {
  dragging: boolean;
  onKeyMove: (direction: -1 | 1) => void;
  onDragStart: () => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

interface TodoRowProps {
  todo: Todo;
  now: LocalNow;
  onToggle: (done: boolean) => void;
  onDelete: () => void;
  /** Saves an edit; resolves true when it was saved. */
  onSave: (fields: TodoFields) => Promise<boolean>;
  /** Absent when the list cannot be reordered (other views) or the todo is done. */
  reorder?: RowReorder;
}

/** One todo: checkbox, title (a click opens it to edit) that gets struck through, due label, and a delete button on hover. */
export function TodoRow({ todo, now, onToggle, onDelete, onSave, reorder }: TodoRowProps) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const done = todo.doneAt !== null;
  const due = done ? null : formatDue(todo.dueDate, todo.dueTime, now, i18n.language);

  const onTitleKeyDown = (event: KeyboardEvent) => {
    if (!reorder || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      reorder.onKeyMove(event.key === 'ArrowUp' ? -1 : 1);
    }
  };

  if (editing) {
    return (
      <TodoEditor
        todo={todo}
        onCancel={() => setEditing(false)}
        onSave={async (fields) => {
          const saved = await onSave(fields);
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
      className={`group bg-card border-line flex h-12 items-center gap-3 rounded-lg border px-3 ${
        reorder?.dragging ? 'opacity-50' : ''
      }`}
    >
      <Checkbox label={todo.title} checked={done} onChange={onToggle} />
      <button
        type="button"
        onClick={() => setEditing(true)}
        onKeyDown={onTitleKeyDown}
        data-todo-title={todo.id}
        aria-keyshortcuts={reorder ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        aria-label={t('todos.edit.open', { title: todo.title })}
        title={t('todos.edit.openTip')}
        className="min-w-0 flex-1 truncate text-left text-[14px]"
      >
        <StrikeText done={done}>{todo.title}</StrikeText>
      </button>
      {due && (
        <span
          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
            due.overdue ? 'bg-clay-soft text-clay-text' : 'bg-sunken text-ink-2'
          }`}
        >
          {due.text}
        </span>
      )}
      <button
        type="button"
        aria-label={t('todos.delete', { title: todo.title })}
        title={t('todos.deleteTip')}
        onClick={onDelete}
        className="text-ink-3 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </li>
  );
}
