import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

export const TABS = ['todos', 'notes', 'docs'] as const;
export type PanelTab = (typeof TABS)[number];

/** Docs is shown but not available until Phase 4. */
const AVAILABLE: readonly PanelTab[] = TABS.filter((tab) => tab !== 'docs');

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
    const at = AVAILABLE.indexOf(active);
    let next: PanelTab | undefined;
    if (event.key === 'ArrowRight') next = AVAILABLE[(at + 1) % AVAILABLE.length];
    else if (event.key === 'ArrowLeft')
      next = AVAILABLE[(at - 1 + AVAILABLE.length) % AVAILABLE.length];
    else if (event.key === 'Home') next = AVAILABLE[0];
    else if (event.key === 'End') next = AVAILABLE[AVAILABLE.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  return (
    <div role="tablist" aria-label={t('notch.tabs.label')} className="flex gap-4 text-[13px]">
      {TABS.map((tab) => {
        const unavailable = tab === 'docs';
        return (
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
            aria-controls={unavailable ? undefined : tabPanelId(tab)}
            disabled={unavailable}
            tabIndex={focusable && tab === active ? 0 : -1}
            onClick={() => onChange(tab)}
            className={`leading-[26px] ${
              tab === active ? 'border-clay border-b-2 font-semibold' : inactiveClass
            } ${unavailable ? 'cursor-default opacity-50' : ''}`}
          >
            {t(`notch.tabs.${tab}`)}
          </button>
        );
      })}
    </div>
  );
}
