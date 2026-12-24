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

/** How many todos each view holds. */
function countFor(view: TodoListView, counts: TodoCounts | null): number | null {
  return counts ? counts[view] : null;
}

/**
 * The switch between All, Today, Upcoming and Done: four words with their counts, or, in a narrow panel where they
 * would not fit, one button with the current view that opens a menu of them. A medium panel has room for one count.
 */
export function TodoViews({ view, counts, onChange }: TodoViewsProps) {
  const { t } = useTranslation();
  const size = usePanelSize();
  const name = (option: TodoListView) => {
    const count = countFor(option, counts);
    return count ? `${t(`todos.views.${option}`)} (${count})` : t(`todos.views.${option}`);
  };

  if (size === 'narrow') {
    return (
      <DropdownMenu
        label={t('todos.views.label')}
        align="start"
        className="bg-card flex h-8 min-w-0 flex-1 items-center justify-between rounded-lg px-3 text-[12px] font-medium"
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
      look="text"
      label={t('todos.views.label')}
      options={TODO_VIEWS}
      value={view}
      onChange={onChange}
      optionLabel={name}
      renderOption={(option) => {
        const count = size === 'wide' || option === view ? countFor(option, counts) : null;
        return (
          <span className="flex items-baseline gap-[5px]">
            {t(`todos.views.${option}`)}
            {count ? (
              <span aria-hidden="true" className="text-ink-2 text-[12px] font-normal tabular-nums">
                {count}
              </span>
            ) : null}
          </span>
        );
      }}
    />
  );
}
