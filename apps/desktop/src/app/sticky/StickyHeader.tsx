import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { PanelSize } from '@/features/panel/panelSize';
import { PanelTabs, type PanelTab } from '@/features/spaces/PanelTabs';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { tauriDataApi } from '@/lib/ipc/data';
import { visibleActions } from './headerFit';
import type { Workspace } from '@/features/todos/useWorkspace';

interface StickyHeaderProps {
  size: PanelSize;
  tab: PanelTab;
  tabs?: readonly PanelTab[];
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

/** One action of the header, in the order they are kept: the last ones fold away first. */
interface HeaderAction {
  key: string;
  icon: IconName;
  label: string;
  pressed?: boolean;
  onSelect: () => void;
}

/** Padding, the gaps between the three parts, the free drag strip, the Space's margin and close. */
const FIXED_ROOM = 32 + 16 + 24 + 4 + 28;

/**
 * Measures how many actions fit between the tabs and the Space. The header, the tabs and the
 * Space are watched, so a longer language, another Space name or a resize refolds the row.
 */
function useActionRoom(
  header: HTMLElement | null,
  tabs: HTMLElement | null,
  space: HTMLElement | null,
): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    if (!header || !tabs || !space) return;
    const update = () =>
      setRoom(header.clientWidth - tabs.offsetWidth - space.offsetWidth - FIXED_ROOM);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    for (const element of [header, tabs, space]) observer.observe(element);
    return () => observer.disconnect();
  }, [header, tabs, space]);
  return room;
}

/**
 * The top row of the sticky panel, which folds with the room it has:
 * - the tabs side by side when wide, one menu button otherwise;
 * - the Space and the close button always stay;
 * - search, pin, scan, Settings, collapse and expand stay as long as they fit; the ones that do not
 *   (expand first, search last) move into a "more" menu. A narrow panel folds them all.
 *
 * A strip of the row stays free to drag the window by.
 */
export function StickyHeader({
  size,
  tab,
  tabs,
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
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [tabsBox, setTabsBox] = useState<HTMLDivElement | null>(null);
  const [spaceBox, setSpaceBox] = useState<HTMLSpanElement | null>(null);
  const room = useActionRoom(header, tabsBox, spaceBox);

  const actions: HeaderAction[] = [
    { key: 'search', icon: 'search', label: t('search.open'), onSelect: onSearch },
    { key: 'pin', icon: 'pin', label: pinLabel, pressed: pinned, onSelect: onTogglePin },
    { key: 'scan', icon: 'scan', label: t('capture.scan'), onSelect: onScan },
    { key: 'settings', icon: 'settings', label: t('settings.open'), onSelect: onSettings },
    { key: 'collapse', icon: 'collapse', label: t('sticky.collapse'), onSelect: onCollapse },
    {
      key: 'expand',
      icon: expanded ? 'restore' : 'expand',
      label: expandLabel,
      pressed: expanded,
      onSelect: onToggleExpanded,
    },
  ];
  const shown = size === 'narrow' ? 0 : visibleActions(room, actions.length);
  const folded: DropdownItem[] = actions.slice(shown).map((action) => ({
    key: action.key,
    label: action.label,
    onSelect: action.onSelect,
  }));

  return (
    <header
      ref={setHeader}
      data-tauri-drag-region
      onDoubleClick={(event) => {
        // Only the empty strip of the row: a double-click on a control is not a fold.
        if ((event.target as HTMLElement).hasAttribute('data-tauri-drag-region')) onCollapse();
      }}
      className="flex shrink-0 cursor-grab items-center gap-2 px-4 pt-4 pb-1 active:cursor-grabbing"
    >
      <div ref={setTabsBox} className="min-w-0 shrink-0">
        <PanelTabs
          tabs={tabs}
          active={tab}
          onChange={onTab}
          inactiveClass="text-ink-2"
          compact={size !== 'wide'}
        />
      </div>
      <span data-tauri-drag-region className="min-w-3 flex-1 self-stretch" />
      <div className="flex shrink-0 items-center gap-1">
        <span ref={setSpaceBox} className="mr-1">
          <SpaceMenu workspace={workspace} api={tauriDataApi} />
        </span>
        {actions.slice(0, shown).map((action) => (
          <IconButton
            key={action.key}
            icon={action.icon}
            label={action.label}
            pressed={action.pressed}
            onClick={action.onSelect}
          />
        ))}
        {folded.length > 0 && (
          <DropdownMenu
            label={t('sticky.more')}
            title={t('sticky.more')}
            className="text-ink-2 hover:text-ink grid h-7 w-7 place-items-center rounded-md"
            items={folded}
          >
            <Icon name="more" />
          </DropdownMenu>
        )}
        <IconButton icon="close" label={t('sticky.hide')} onClick={onHide} />
      </div>
    </header>
  );
}
