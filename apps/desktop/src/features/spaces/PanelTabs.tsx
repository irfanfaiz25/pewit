import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon, type IconName } from '@/components/ui/Icon';

export const TABS = ['todos', 'notes', 'docs', 'checkin', 'findings'] as const;
export type PanelTab = (typeof TABS)[number];

const TAB_ICONS: Record<PanelTab, IconName> = {
  todos: 'listChecks',
  notes: 'edit',
  docs: 'doc',
  checkin: 'message',
  findings: 'camera',
};

export const tabId = (tab: PanelTab) => `panel-tab-${tab}`;
export const tabPanelId = (tab: PanelTab) => `panel-tabpanel-${tab}`;

interface PanelTabsProps {
  /** The tabs to show; Findings only from the first finding on. */
  tabs?: readonly PanelTab[];
  active: PanelTab;
  onChange: (tab: PanelTab) => void;
  /** Keeps the tabs out of the tab order while the panel is hidden. */
  focusable?: boolean;
  /** Text color classes of the inactive tabs (the notch sits on black, the sticky on paper). */
  inactiveClass: string;
  /** Not enough room for the tabs side by side: one button with the current tab opens a menu of them. */
  compact?: boolean;
  /**
   * Little room (each side of the notch): only the selected tab shows its name, the others are
   * icons. Every tab keeps its accessible name and a tooltip.
   */
  icons?: boolean;
}

/**
 * The tabs of a panel. Left and Right (and Home and End) move between the available tabs and
 * select them, as in the WAI-ARIA tabs pattern; only the selected tab is in the Tab order.
 */
export function PanelTabs({
  tabs = TABS,
  active,
  onChange,
  focusable = true,
  inactiveClass,
  compact = false,
  icons = false,
}: PanelTabsProps) {
  const { t } = useTranslation();
  const buttons = useRef(new Map<PanelTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    const at = tabs.indexOf(active);
    let next: PanelTab | undefined;
    if (event.key === 'ArrowRight') next = tabs[(at + 1) % tabs.length];
    else if (event.key === 'ArrowLeft') next = tabs[(at - 1 + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  if (compact) {
    return (
      <DropdownMenu
        // The panel below is labelled by this button, as it is by the selected tab otherwise.
        id={tabId(active)}
        label={t('notch.tabs.label')}
        align="start"
        className="border-clay -mb-px flex h-[26px] items-center gap-1 border-b-2 text-[13px] font-semibold"
        items={tabs.map((tab) => ({
          key: tab,
          label: t(`notch.tabs.${tab}`),
          checked: tab === active,
          onSelect: () => onChange(tab),
        }))}
      >
        {t(`notch.tabs.${active}`)}
        <span aria-hidden="true" className="text-ink-3 text-[10px]">
          ▾
        </span>
      </DropdownMenu>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={t('notch.tabs.label')}
      className={`flex text-[13px] ${icons ? 'gap-3' : 'gap-4'}`}
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          ref={(node) => {
            if (node) buttons.current.set(tab, node);
            else buttons.current.delete(tab);
          }}
          id={tabId(tab)}
          onKeyDown={onKeyDown}
          type="button"
          role="tab"
          aria-selected={tab === active}
          aria-controls={tabPanelId(tab)}
          tabIndex={focusable && tab === active ? 0 : -1}
          onClick={() => onChange(tab)}
          aria-label={icons ? t(`notch.tabs.${tab}`) : undefined}
          title={icons && tab !== active ? t(`notch.tabs.${tab}`) : undefined}
          className={`flex items-center gap-1.5 leading-[26px] whitespace-nowrap ${
            tab === active ? 'border-clay border-b-2 font-semibold' : inactiveClass
          }`}
        >
          {icons && <Icon name={TAB_ICONS[tab]} />}
          {(!icons || tab === active) && t(`notch.tabs.${tab}`)}
        </button>
      ))}
    </div>
  );
}
