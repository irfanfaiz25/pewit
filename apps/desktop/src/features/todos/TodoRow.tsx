import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { StrikeText } from '@/components/ui/StrikeText';
import type { Todo } from '@/lib/ipc/data';
import { formatDue, type LocalNow } from './due';

interface TodoRowProps {
  todo: Todo;
  now: LocalNow;
  onToggle: (done: boolean) => void;
  onDelete: () => void;
}

/** One todo: checkbox, title that gets struck through, due label, and a delete button on hover. */
export function TodoRow({ todo, now, onToggle, onDelete }: TodoRowProps) {
  const { t, i18n } = useTranslation();
  const done = todo.doneAt !== null;
  const due = done ? null : formatDue(todo.dueDate, todo.dueTime, now, i18n.language);

  return (
    <li className="group bg-card border-line flex h-12 items-center gap-3 rounded-lg border px-3">
      <Checkbox label={todo.title} checked={done} onChange={onToggle} />
      <span className="flex-1 truncate text-[14px]">
        <StrikeText done={done}>{todo.title}</StrikeText>
      </span>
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
