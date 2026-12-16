import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { IconButton } from '@/components/ui/IconButton';
import type { PanelSize } from '@/features/panel/panelSize';
import { PanelTabs, type PanelTab } from '@/features/spaces/PanelTabs';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { tauriDataApi } from '@/lib/ipc/data';
import type { Workspace } from '@/features/todos/useWorkspace';

interface StickyHeaderProps {
  size: PanelSize;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  workspace: Workspace;
  pinned: boolean;
  /** The window is grown to the screen's height. */
  expanded: boolean;
  onSearch: () => void;
  onScan: () => void;
  onTogglePin: () => void;
  onCollapse: () => void;
  onToggleExpanded: () => void;
  onSettings: () => void;
  onHide: () => void;
}

/**
 * The top row of the sticky panel, which folds with the room it has:
 * - wide: the tabs side by side, then the Space, search, scan, pin, Settings and close;
 * - medium: the tabs become one menu button;
 * - narrow: search, scan, pin and Settings move into a "more" menu; the Space and the close button stay.
 *
 * The close button is never folded away, and a strip of the row stays free to drag the window by.
 */
export function StickyHeader({
  size,
  tab,
  onTab,
  workspace,
  pinned,
  expanded,
  onSearch,
  onScan,
  onTogglePin,
  onCollapse,
  onToggleExpanded,
  onSettings,
  onHide,
}: StickyHeaderProps) {
  const { t } = useTranslation();
  const pinLabel = pinned ? t('sticky.unpin') : t('sticky.pin');
  const expandLabel = expanded ? t('sticky.restore') : t('sticky.expand');

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={(event) => {
        // Only the empty strip of the row: a double-click on a control is not a fold.
        if ((event.target as HTMLElement).hasAttribute('data-tauri-drag-region')) onCollapse();
      }}
      className="flex shrink-0 cursor-grab items-center gap-2 px-4 pt-4 pb-2 active:cursor-grabbing"
    >
      <div className="min-w-0 shrink-0">
        <PanelTabs
          active={tab}
          onChange={onTab}
          inactiveClass="text-ink-2"
          compact={size !== 'wide'}
        />
      </div>
      <span data-tauri-drag-region className="min-w-3 flex-1 self-stretch" />
      <div className="flex shrink-0 items-center gap-1">
        <span className="mr-1">
          <SpaceMenu workspace={workspace} api={tauriDataApi} />
        </span>
        {size === 'narrow' ? (
          <DropdownMenu
            label={t('sticky.more')}
            className="text-ink-2 hover:text-ink grid h-7 w-7 place-items-center rounded-md text-[16px] leading-none"
            items={[
              { key: 'search', label: t('search.open'), onSelect: onSearch },
              { key: 'scan', label: t('capture.scan'), onSelect: onScan },
              { key: 'pin', label: pinLabel, onSelect: onTogglePin },
              { key: 'collapse', label: t('sticky.collapse'), onSelect: onCollapse },
              { key: 'expand', label: expandLabel, onSelect: onToggleExpanded },
              { key: 'settings', label: t('settings.open'), onSelect: onSettings },
            ]}
          >
            <span aria-hidden="true">⋯</span>
          </DropdownMenu>
        ) : (
          <>
            <IconButton icon="search" label={t('search.open')} onClick={onSearch} />
            <IconButton icon="scan" label={t('capture.scan')} onClick={onScan} />
            <IconButton icon="pin" label={pinLabel} pressed={pinned} onClick={onTogglePin} />
            <IconButton icon="collapse" label={t('sticky.collapse')} onClick={onCollapse} />
            <IconButton
              icon={expanded ? 'restore' : 'expand'}
              label={expandLabel}
              pressed={expanded}
              onClick={onToggleExpanded}
            />
            <IconButton icon="settings" label={t('settings.open')} onClick={onSettings} />
          </>
        )}
        <IconButton icon="close" label={t('sticky.hide')} onClick={onHide} />
      </div>
    </header>
  );
}
