import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { usePanelSize } from '@/features/panel/panelSize';
import type { TodoCounts } from '@/lib/ipc/data';
import { TODO_VIEWS, type TodoListView } from './todoListing';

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

/**
 * The switch between Open, Today, Upcoming and Done: four buttons side by side, or, in a narrow
 * panel where they would not fit, one button with the current view that opens a menu of them.
 */
export function TodoViews({ view, counts, onChange }: TodoViewsProps) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const name = (option: TodoListView) => {
    const count = countFor(option, counts);
    return count ? `${t(`todos.views.${option}`)} (${count})` : t(`todos.views.${option}`);
  };

  if (narrow) {
    return (
      <DropdownMenu
        label={t('todos.views.label')}
        align="start"
        className="bg-sunken border-line flex h-8 w-full items-center justify-between rounded-md border px-3 text-[12px] font-medium"
        items={TODO_VIEWS.map((option) => ({
          key: option,
          label: name(option),
          checked: option === view,
          onSelect: () => onChange(option),
        }))}
      >
        <span className="truncate">{name(view)}</span>
        <span aria-hidden="true" className="text-ink-3 ml-2 text-[10px]">
          ▾
        </span>
      </DropdownMenu>
    );
  }

  return (
    <SegmentedControl
      fill
      label={t('todos.views.label')}
      options={TODO_VIEWS}
      value={view}
      onChange={onChange}
      optionLabel={name}
      renderOption={(option) => {
        const count = countFor(option, counts);
        return (
          <span className="flex items-baseline justify-center gap-1">
            <span className="truncate">{t(`todos.views.${option}`)}</span>
            {count ? (
              <span aria-hidden="true" className="text-ink-3 font-mono text-[10px]">
                {count}
              </span>
            ) : null}
          </span>
        );
      }}
    />
  );
}
