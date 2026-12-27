import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { tabId, tabPanelId } from '@/features/spaces/PanelTabs';
import { MODULES, type ModuleId } from './modules';

/** A tab of the notch: one of the island's modules (D-116). Home is the one the sticky panel does not have. */
export type NotchTab = ModuleId;

/** Home, Code, Timer, Prayer times and Music are the notch's own tabs; the others are the shared panel's. */
export type OwnTab = 'home' | 'code' | 'timer' | 'prayer' | 'music';
export const isOwn = (tab: string): tab is OwnTab =>
  tab === 'home' || tab === 'code' || tab === 'timer' || tab === 'prayer' || tab === 'music';

/** How many of the first tabs always show their name; the rest are icons, with the open one's name beside them. */
export const NAMED_TABS = 4;

const ALL_TABS: readonly NotchTab[] = MODULES.map((module) => module.id);
const ICONS = Object.fromEntries(MODULES.map((module) => [module.id, module.icon])) as Record<
  NotchTab,
  (typeof MODULES)[number]['icon']
>;

interface NotchTabsProps {
  /** The tabs to show, in order (the person's choice, D-116). Default: all of them. */
  tabs?: readonly NotchTab[];
  active: NotchTab;
  onChange: (tab: NotchTab) => void;
  /** Keeps the tabs out of the tab order while the panel is closed. */
  focusable: boolean;
  /** Where a tab has something that needs the person (a small dot). */
  attention?: Partial<Record<NotchTab, boolean>>;
}

/**
 * The tabs of the open panel (D-148), in one row at its top, where the hand already is when the panel
 * opens. The first four have an icon and a name; the others are icons, and the open one's name stands
 * beside them. A paper-white pill slides to the chosen tab.
 * Left and Right (and Home and End) move between the tabs, as in the WAI-ARIA tabs pattern.
 */
export function NotchTabs({
  tabs = ALL_TABS,
  active,
  onChange,
  focusable,
  attention,
}: NotchTabsProps) {
  const { t, i18n } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<NotchTab, HTMLButtonElement>());
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const order = tabs.join(',');

  // Where the chosen tab is: read from layout, again when the row changes size (another language or order).
  useLayoutEffect(() => {
    const read = () => {
      const node = buttons.current.get(active);
      const next = node?.offsetWidth ? { left: node.offsetLeft, width: node.offsetWidth } : null;
      setPill((now) => (now?.left === next?.left && now?.width === next?.width ? now : next));
    };
    read();
    if (!row.current || typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(read);
    watcher.observe(row.current);
    return () => watcher.disconnect();
  }, [active, order, i18n.language]);

  const onKeyDown = (event: KeyboardEvent) => {
    const at = Math.max(0, tabs.indexOf(active));
    let next: NotchTab | undefined;
    if (event.key === 'ArrowRight') next = tabs[(at + 1) % tabs.length];
    else if (event.key === 'ArrowLeft') next = tabs[(at - 1 + tabs.length) % tabs.length];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  const tabButton = (tab: NotchTab, named: boolean) => {
    const selected = tab === active;
    const name = t(`notch.tabs.${tab}`);
    // A tab opened from elsewhere (a search hit) may not be in the row: the first one takes the focus.
    const entry = tabs.includes(active) ? selected : tab === tabs[0];
    return (
      <button
        key={tab}
        ref={(node) => {
          if (node) buttons.current.set(tab, node);
          else buttons.current.delete(tab);
        }}
        id={isOwn(tab) ? `panel-tab-${tab}` : tabId(tab)}
        type="button"
        role="tab"
        aria-selected={selected}
        aria-controls={isOwn(tab) ? `panel-tabpanel-${tab}` : tabPanelId(tab)}
        aria-label={name}
        title={name}
        tabIndex={focusable && entry ? 0 : -1}
        onKeyDown={onKeyDown}
        onClick={() => onChange(tab)}
        className={`relative flex h-8 shrink-0 items-center justify-center gap-[7px] rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${
          named ? 'px-3' : 'w-9'
        } ${selected ? 'text-notch' : 'text-ink-2 hover:text-ink'} ${
          // Until the pill has been measured the tab is its own pill, so it is never unreadable.
          selected && !pill ? 'bg-ink' : ''
        }`}
      >
        <Icon name={ICONS[tab]} className="h-4 w-4 shrink-0" aria-hidden="true" />
        {named && <span>{name}</span>}
        {attention?.[tab] && !selected && (
          <span
            aria-hidden="true"
            className="bg-clay absolute top-[5px] right-1.5 h-1.5 w-1.5 rounded-full"
          />
        )}
      </button>
    );
  };

  const named = tabs.slice(0, NAMED_TABS);
  const icons = tabs.slice(NAMED_TABS);
  return (
    <div
      ref={row}
      role="tablist"
      aria-label={t('notch.tabs.label')}
      className="relative -mx-1 flex h-[34px] items-center"
    >
      {pill && (
        <span
          aria-hidden="true"
          className="bg-ink absolute top-px left-0 h-8 rounded-full"
          style={{
            width: pill.width,
            transform: `translateX(${pill.left}px)`,
            transition: 'transform var(--motion-reveal-move), width var(--motion-reveal-move)',
          }}
        />
      )}
      {named.map((tab) => tabButton(tab, true))}
      <span
        aria-hidden="true"
        className="min-w-0 flex-1 truncate pr-2 pl-3 text-right text-[13px] font-medium"
      >
        {icons.includes(active) ? t(`notch.tabs.${active}`) : ''}
      </span>
      {icons.map((tab) => tabButton(tab, false))}
    </div>
  );
}
