import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export const SETTINGS_TABS = [
  'general',
  'checkin',
  'shortcuts',
  'docs',
  'sharing',
  'ai',
  'data',
  'about',
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const tabId = (tab: SettingsTab) => `settings-tab-${tab}`;
const panelId = (tab: SettingsTab) => `settings-panel-${tab}`;

interface SettingsTabsProps {
  active: SettingsTab;
  onChange: (tab: SettingsTab) => void;
  children: ReactNode;
}

/**
 * The sections of Settings as tabs. Left and Right (and Home and End) move between them, as in
 * the WAI-ARIA tabs pattern; only the chosen tab is in the Tab order.
 */
export function SettingsTabs({ active, onChange, children }: SettingsTabsProps) {
  const { t } = useTranslation();
  const buttons = useRef(new Map<SettingsTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    const at = SETTINGS_TABS.indexOf(active);
    let next: SettingsTab | undefined;
    if (event.key === 'ArrowRight') next = SETTINGS_TABS[(at + 1) % SETTINGS_TABS.length];
    else if (event.key === 'ArrowLeft') {
      next = SETTINGS_TABS[(at - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length];
    } else if (event.key === 'Home') next = SETTINGS_TABS[0];
    else if (event.key === 'End') next = SETTINGS_TABS[SETTINGS_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div
        role="tablist"
        aria-label={t('settings.title')}
        className="border-line flex flex-wrap gap-x-5 gap-y-1 border-b"
      >
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab}
            ref={(node) => {
              if (node) buttons.current.set(tab, node);
              else buttons.current.delete(tab);
            }}
            id={tabId(tab)}
            type="button"
            role="tab"
            aria-selected={tab === active}
            aria-controls={panelId(tab)}
            tabIndex={tab === active ? 0 : -1}
            onKeyDown={onKeyDown}
            onClick={() => onChange(tab)}
            className={`-mb-px h-8 text-[13px] ${
              tab === active ? 'border-clay border-b-2 font-semibold' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {t(`settings.tabs.${tab}`)}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={panelId(active)}
        aria-labelledby={tabId(active)}
        className="-mx-1 flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-1 pb-4"
      >
        {children}
      </div>
    </div>
  );
}
