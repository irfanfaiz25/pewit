import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { usePanelSize } from '@/features/panel/panelSize';
import { Icon } from '@/components/ui/Icon';
import { TODO_SORTS, type TodoSort } from './sort';

interface SortMenuProps {
  sort: TodoSort;
  /** The order this view has by itself; the button names any other one. */
  usual: TodoSort;
  starredOnly: boolean;
  onSort: (sort: TodoSort) => void;
  onStarredOnly: (on: boolean) => void;
  /** Whether completed todos are shown; absent where they cannot be hidden (the Done view). */
  showDone?: boolean;
  onShowDone?: (show: boolean) => void;
}

/**
 * The order of the list, the "Starred only" filter and "Show completed", in one small menu. The button names the
 * sort when it is not the usual one, so a list in another order is never a puzzle.
 */
export function SortMenu({
  sort,
  usual,
  starredOnly,
  onSort,
  onStarredOnly,
  showDone,
  onShowDone,
}: SortMenuProps) {
  const { t } = useTranslation();
  const roomy = usePanelSize() === 'wide';
  const active = sort !== usual || starredOnly || showDone === false;
  return (
    <DropdownMenu
      label={t('todos.sort.label')}
      title={t('todos.sort.label')}
      className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium ${
        active ? 'text-clay-text' : 'text-ink-2 hover:text-ink'
      }`}
      items={[
        ...TODO_SORTS.map((option) => ({
          key: option,
          label: t(`todos.sort.${option}`),
          checked: option === sort,
          onSelect: () => onSort(option),
        })),
        {
          key: 'starredOnly',
          label: t('todos.sort.starredOnly'),
          checked: starredOnly,
          checkbox: true,
          separatorBefore: true,
          onSelect: () => onStarredOnly(!starredOnly),
        },
        ...(showDone !== undefined && onShowDone
          ? [
              {
                key: 'showDone',
                label: t('todos.sort.showDone'),
                checked: showDone,
                checkbox: true,
                hint: '⌘⇧H',
                keyshortcuts: 'Meta+Shift+H',
                onSelect: () => onShowDone(!showDone),
              },
            ]
          : []),
      ]}
    >
      <Icon
        name={starredOnly ? 'star' : 'sort'}
        size="sm"
        fill={starredOnly ? 'currentColor' : 'none'}
      />
      {/* A narrow panel has no room for the name beside the filters; the colour and the menu say it there. */}
      {sort !== usual && roomy && <span>{t(`todos.sort.${sort}`)}</span>}
    </DropdownMenu>
  );
}
