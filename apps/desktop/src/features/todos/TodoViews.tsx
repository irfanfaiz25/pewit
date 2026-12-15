import { useTranslation } from 'react-i18next';
import type { TodoCounts } from '@/lib/ipc/data';
import { TODO_VIEWS, type TodoListView } from './useWorkspace';

interface TodoViewsProps {
  view: TodoListView;
  counts: TodoCounts | null;
  onChange: (view: TodoListView) => void;
}

/** How many todos each view holds (open is shown in the heading, so it has no number here). */
function countFor(view: TodoListView, counts: TodoCounts | null): number | null {
  if (!counts || view === 'open') return null;
  return counts[view];
}

/** The switch between Open, Today, Upcoming and Done. */
export function TodoViews({ view, counts, onChange }: TodoViewsProps) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('todos.views.label')}
      className="bg-sunken flex gap-0.5 rounded-md p-0.5"
    >
      {TODO_VIEWS.map((option) => {
        const count = countFor(option, counts);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={option === view}
            onClick={() => onChange(option)}
            className={`h-7 flex-1 rounded-sm px-2 text-[12px] font-medium transition-colors ${
              option === view ? 'bg-raised text-ink shadow-sm' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {t(`todos.views.${option}`)}
            {count ? ' ' : null}
            {count ? <span className="text-ink-3 font-mono text-[10px]">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
