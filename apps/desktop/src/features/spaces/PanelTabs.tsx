import { useTranslation } from 'react-i18next';

export const TABS = ['todos', 'notes', 'docs'] as const;
export type PanelTab = (typeof TABS)[number];

interface PanelTabsProps {
  active: PanelTab;
  onChange: (tab: PanelTab) => void;
  /** Keeps the tabs out of the tab order while the panel is hidden. */
  focusable?: boolean;
  /** Text color classes of the inactive tabs (the notch sits on black, the sticky on paper). */
  inactiveClass: string;
}

/** The tabs of a panel. Docs is shown but not available until Phase 4. */
export function PanelTabs({ active, onChange, focusable = true, inactiveClass }: PanelTabsProps) {
  const { t } = useTranslation();
  return (
    <div role="tablist" className="flex gap-4 text-[13px]">
      {TABS.map((tab) => {
        const unavailable = tab === 'docs';
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={tab === active}
            disabled={unavailable}
            tabIndex={focusable && !unavailable ? 0 : -1}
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
