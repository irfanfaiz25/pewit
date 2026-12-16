import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { usePanelSize } from '@/features/panel/panelSize';
import type { Space, Todo } from '@/lib/ipc/data';
import type { BulkChange } from './useTodoActions';

interface SelectionBarProps {
  selected: readonly Todo[];
  /** The Spaces the selection can be moved to. */
  spaces: readonly Space[];
  onChange: (change: BulkChange) => void;
  onClear: () => void;
}

const ACTION =
  'text-ink-2 hover:text-ink hover:bg-sunken flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium';

/**
 * What can be done to the selected todos at once: complete (or reopen), star (or unstar), move
 * and delete. Each is one change with one undo. Esc or the close button clears the selection.
 */
export function SelectionBar({ selected, spaces, onChange, onClear }: SelectionBarProps) {
  const { t } = useTranslation();
  // A narrow panel shows the actions as icons; their names stay for screen readers.
  const text = usePanelSize() === 'narrow' ? 'sr-only' : undefined;
  const allDone = selected.every((todo) => todo.doneAt !== null);
  const allStarred = selected.every((todo) => todo.starred);
  const targets = spaces.filter((space) => selected.some((todo) => todo.spaceId !== space.id));

  return (
    <div
      role="toolbar"
      aria-label={t('todos.select.bar')}
      className="bg-raised border-line flex items-center gap-1 rounded-lg border px-2 py-1 shadow-sm"
    >
      <span role="status" className="text-ink mr-auto pl-1 text-[12px] font-semibold">
        {t('todos.select.count', { count: selected.length })}
      </span>
      <button
        type="button"
        className={ACTION}
        onClick={() => onChange({ kind: 'done', done: !allDone })}
      >
        <Icon name="check" size="sm" />
        <span className={text}>{t(allDone ? 'todos.select.reopen' : 'todos.select.done')}</span>
      </button>
      <button
        type="button"
        className={ACTION}
        onClick={() => onChange({ kind: 'starred', starred: !allStarred })}
      >
        <Icon name="star" size="sm" fill={allStarred ? 'currentColor' : 'none'} />
        <span className={text}>{t(allStarred ? 'todos.select.unstar' : 'todos.select.star')}</span>
      </button>
      {targets.length > 0 && (
        <DropdownMenu
          label={t('todos.select.move')}
          className={ACTION}
          items={targets.map((space) => ({
            key: space.id,
            label: space.name,
            onSelect: () => onChange({ kind: 'move', spaceId: space.id }),
          }))}
        >
          <Icon name="arrowRight" size="sm" />
          <span className={text}>{t('todos.select.move')}</span>
        </DropdownMenu>
      )}
      <button type="button" className={ACTION} onClick={() => onChange({ kind: 'delete' })}>
        <Icon name="trash" size="sm" />
        <span className={text}>{t('todos.select.delete')}</span>
      </button>
      <IconButton icon="close" size="sm" label={t('todos.select.clear')} onClick={onClear} />
    </div>
  );
}
