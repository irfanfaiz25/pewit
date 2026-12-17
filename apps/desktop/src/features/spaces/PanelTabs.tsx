import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';

export const TABS = ['todos', 'notes', 'docs', 'checkin'] as const;
export type PanelTab = (typeof TABS)[number];

export const tabId = (tab: PanelTab) => `panel-tab-${tab}`;
export const tabPanelId = (tab: PanelTab) => `panel-tabpanel-${tab}`;

interface PanelTabsProps {
  active: PanelTab;
  onChange: (tab: PanelTab) => void;
  /** Keeps the tabs out of the tab order while the panel is hidden. */
  focusable?: boolean;
  /** Text color classes of the inactive tabs (the notch sits on black, the sticky on paper). */
  inactiveClass: string;
  /** Not enough room for the tabs side by side: one button with the current tab opens a menu of them. */
  compact?: boolean;
}

/**
 * The tabs of a panel. Left and Right (and Home and End) move between the available tabs and
 * select them, as in the WAI-ARIA tabs pattern; only the selected tab is in the Tab order.
 */
export function PanelTabs({
  active,
  onChange,
  focusable = true,
  inactiveClass,
  compact = false,
}: PanelTabsProps) {
  const { t } = useTranslation();
  const buttons = useRef(new Map<PanelTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    const at = TABS.indexOf(active);
    let next: PanelTab | undefined;
    if (event.key === 'ArrowRight') next = TABS[(at + 1) % TABS.length];
    else if (event.key === 'ArrowLeft') next = TABS[(at - 1 + TABS.length) % TABS.length];
    else if (event.key === 'Home') next = TABS[0];
    else if (event.key === 'End') next = TABS[TABS.length - 1];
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
        items={TABS.map((tab) => ({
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
    <div role="tablist" aria-label={t('notch.tabs.label')} className="flex gap-4 text-[13px]">
      {TABS.map((tab) => (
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
          className={`leading-[26px] whitespace-nowrap ${
            tab === active ? 'border-clay border-b-2 font-semibold' : inactiveClass
          }`}
        >
          {t(`notch.tabs.${tab}`)}
        </button>
      ))}
    </div>
  );
}
