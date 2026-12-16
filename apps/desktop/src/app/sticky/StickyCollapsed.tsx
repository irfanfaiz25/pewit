import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import type { PanelTab } from '@/features/spaces/PanelTabs';
import type { Workspace } from '@/features/todos/useWorkspace';

interface StickyCollapsedProps {
  tab: PanelTab;
  workspace: Workspace;
  onUnfold: () => void;
  onHide: () => void;
}

/**
 * The sticky panel folded to its title row (Cmd+Shift+M): the tab, the active Space and how many
 * todos are open, so it still says something while it takes almost no room. The row is the drag
 * area; a double-click on it unfolds the panel.
 */
export function StickyCollapsed({ tab, workspace, onUnfold, onHide }: StickyCollapsedProps) {
  const { t } = useTranslation();
  const space = workspace.activeSpace;
  const open = workspace.counts?.open;

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={onUnfold}
      className="flex h-full cursor-grab items-center gap-2 px-4 active:cursor-grabbing"
    >
      <h2 data-tauri-drag-region className="font-serif text-[18px] leading-6 italic">
        {t(`notch.tabs.${tab}`)}
      </h2>
      {space && (
        <span
          data-tauri-drag-region
          className="max-w-[120px] truncate rounded-full px-2 text-[11px] leading-5 font-medium"
          style={{
            background: `var(--pill-${space.color}-bg)`,
            color: `var(--pill-${space.color}-fg)`,
          }}
        >
          {space.name}
        </span>
      )}
      {open !== undefined && (
        <span data-tauri-drag-region className="text-ink-2 font-mono text-[11px] tabular-nums">
          {t('todos.openCount', { count: open })}
        </span>
      )}
      <span data-tauri-drag-region className="min-w-3 flex-1 self-stretch" />
      <IconButton icon="unfold" label={t('sticky.unfold')} onClick={onUnfold} />
      <IconButton icon="close" label={t('sticky.hide')} onClick={onHide} />
    </header>
  );
}
