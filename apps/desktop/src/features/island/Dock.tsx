import { useRef, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { tabId, tabPanelId, TABS } from '@/features/spaces/PanelTabs';

/** The dock has one more tab than the sticky panel: Home, the Now list (D-100). */
export const DOCK_TABS = ['home', ...TABS] as const;
export type DockTab = (typeof DOCK_TABS)[number];

const TAB_ICONS: Record<DockTab, IconName> = {
  home: 'home',
  todos: 'listChecks',
  notes: 'edit',
  docs: 'doc',
  checkin: 'sun',
};

interface DockProps {
  active: DockTab;
  onChange: (tab: DockTab) => void;
  /** The "+" orb: start a new todo. */
  onAdd: () => void;
  /** Keeps the dock out of the tab order while the panel is closed. */
  focusable: boolean;
  /** Where a tab has something that needs the person (a small dot). */
  attention?: Partial<Record<DockTab, boolean>>;
  style?: CSSProperties;
  /** The dock's own box (the capsule and the "+"), for the page to measure. */
  rootRef?: Ref<HTMLDivElement>;
}

/**
 * The dock (D-100): a capsule of the panel's tabs that floats under the open panel, outside its
 * black shape, with a round "+" beside it. The chosen tab shows its name; the rest are icons.
 * Left and Right (and Home and End) move between the tabs, as in the WAI-ARIA tabs pattern.
 * Its shadows must stay inside the 30 pt under it (`DOCK_SPACE` in `notch.rs`): the window ends
 * there and would cut a bigger one.
 */
export function Dock({ active, onChange, onAdd, focusable, attention, style, rootRef }: DockProps) {
  const { t } = useTranslation();
  const buttons = useRef(new Map<DockTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    const at = DOCK_TABS.indexOf(active);
    let next: DockTab | undefined;
    if (event.key === 'ArrowRight') next = DOCK_TABS[(at + 1) % DOCK_TABS.length];
    else if (event.key === 'ArrowLeft')
      next = DOCK_TABS[(at - 1 + DOCK_TABS.length) % DOCK_TABS.length];
    else if (event.key === 'Home') next = DOCK_TABS[0];
    else if (event.key === 'End') next = DOCK_TABS[DOCK_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  return (
    <div ref={rootRef} className="flex w-fit items-center gap-3" style={style}>
      <div
        role="tablist"
        aria-label={t('notch.tabs.label')}
        className="bg-raised border-line-strong flex h-12 items-center gap-1 rounded-full border p-1.5 shadow-[0_6px_20px_rgb(0_0_0/0.55)]"
      >
        {DOCK_TABS.map((tab) => {
          const selected = tab === active;
          return (
            <button
              key={tab}
              ref={(node) => {
                if (node) buttons.current.set(tab, node);
                else buttons.current.delete(tab);
              }}
              id={tab === 'home' ? 'panel-tab-home' : tabId(tab)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={tab === 'home' ? 'panel-tabpanel-home' : tabPanelId(tab)}
              aria-label={t(`notch.tabs.${tab}`)}
              title={t(`notch.tabs.${tab}`)}
              tabIndex={focusable && selected ? 0 : -1}
              onKeyDown={onKeyDown}
              onClick={() => onChange(tab)}
              className={`relative flex h-9 items-center gap-2 rounded-full text-[13px] transition-[background-color,color,padding] duration-[180ms] ease-[var(--ease-standard)] ${
                selected
                  ? 'bg-ink/15 text-ink ring-ink/15 px-4 font-semibold ring-1 ring-inset'
                  : 'text-ink-2 hover:text-ink hover:bg-ink/10 w-9 justify-center'
              }`}
            >
              <Icon
                name={TAB_ICONS[tab]}
                className={`h-4 w-4 shrink-0 ${selected ? 'text-clay-text' : ''}`}
                aria-hidden="true"
              />
              {selected && <span>{t(`notch.tabs.${tab}`)}</span>}
              {attention?.[tab] && !selected && (
                <span
                  aria-hidden="true"
                  className="bg-clay absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full"
                />
              )}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        tabIndex={focusable ? 0 : -1}
        aria-label={t('notch.dock.add')}
        title={t('notch.dock.add')}
        onClick={onAdd}
        className="bg-clay text-on-clay hover:bg-clay-hover grid h-12 w-12 place-items-center rounded-full shadow-[0_6px_18px_color-mix(in_srgb,var(--accent-fill)_45%,transparent)] transition-[background-color,transform] duration-[180ms] ease-[var(--ease-standard)] active:scale-95"
      >
        <Icon name="plus" className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}
