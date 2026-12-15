import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

export const TABS = ['todos', 'notes', 'docs'] as const;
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
}

/**
 * The tabs of a panel. Left and Right (and Home and End) move between the available tabs and
 * select them, as in the WAI-ARIA tabs pattern; only the selected tab is in the Tab order.
 */
export function PanelTabs({ active, onChange, focusable = true, inactiveClass }: PanelTabsProps) {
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
          className={`leading-[26px] ${
            tab === active ? 'border-clay border-b-2 font-semibold' : inactiveClass
          }`}
        >
          {t(`notch.tabs.${tab}`)}
        </button>
      ))}
    </div>
  );
}
