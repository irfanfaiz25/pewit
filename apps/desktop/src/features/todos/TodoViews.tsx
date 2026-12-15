import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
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
    <SegmentedControl
      fill
      label={t('todos.views.label')}
      options={TODO_VIEWS}
      value={view}
      onChange={onChange}
      renderOption={(option) => {
        const count = countFor(option, counts);
        return (
          <>
            {t(`todos.views.${option}`)}
            {count ? ' ' : null}
            {count ? <span className="text-ink-3 font-mono text-[10px]">{count}</span> : null}
          </>
        );
      }}
    />
  );
}
