import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { tabId, tabPanelId } from '@/features/spaces/PanelTabs';
import { MODULES, type ModuleId } from './modules';

/** A tab of the notch: one of the island's modules (D-116). Home is the one the sticky panel does not have. */
export type NotchTab = ModuleId;

/** Home, Code, Timer, Prayer times and Music are the notch's own tabs; the others are the shared panel's. */
export type OwnTab = 'home' | 'code' | 'timer' | 'prayer' | 'music';
export const isOwn = (tab: string): tab is OwnTab =>
  tab === 'home' || tab === 'code' || tab === 'timer' || tab === 'prayer' || tab === 'music';

/** How many of the first tabs are always in the row; the rest are under More. */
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
  /** Opens the settings where the tabs are chosen and ordered. */
  onArrange: () => void;
  /** Keeps the tabs out of the tab order while the panel is closed. */
  focusable: boolean;
  /** How many things in a tab need the person: a small dot, and the number under More. */
  attention?: Partial<Record<NotchTab, number>>;
}

const Dot = () => (
  <span
    aria-hidden="true"
    className="bg-clay absolute top-[5px] right-1.5 h-1.5 w-1.5 rounded-full"
  />
);

/**
 * The tabs of the open panel (D-148, D-195), in one row at its top, where the hand already is when the panel opens: the first
 * four, and a menu with the others. The last one opened from that menu stays in the row beside the four, with its name, until
 * another takes its place. A paper-white pill slides to the chosen tab.
 * Left and Right (and Home and End) move between the tabs in the row, as in the WAI-ARIA tabs pattern.
 */
export function NotchTabs({
  tabs = ALL_TABS,
  active,
  onChange,
  onArrange,
  focusable,
  attention = {},
}: NotchTabsProps) {
  const { t, i18n } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<NotchTab, HTMLButtonElement>());
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const [visited, setVisited] = useState<NotchTab | null>(null);

  const named = tabs.slice(0, NAMED_TABS);
  const others = tabs.slice(NAMED_TABS);
  if (others.includes(active) && visited !== active) setVisited(active);
  // A menu with a single tab in it would only hide that tab.
  const only = others.length === 1 ? others[0] : undefined;
  const guest = only ?? others.find((tab) => tab === visited);
  const shown = guest ? [...named, guest] : named;
  const order = shown.join(',');
  const waiting = others.some((tab) => tab !== guest && (attention[tab] ?? 0) > 0);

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
    const at = Math.max(0, shown.indexOf(active));
    let next: NotchTab | undefined;
    if (event.key === 'ArrowRight') next = shown[(at + 1) % shown.length];
    else if (event.key === 'ArrowLeft') next = shown[(at - 1 + shown.length) % shown.length];
    else if (event.key === 'Home') next = shown[0];
    else if (event.key === 'End') next = shown[shown.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    buttons.current.get(next)?.focus();
  };

  const tabButton = (tab: NotchTab) => {
    const selected = tab === active;
    const name = t(`notch.tabs.${tab}`);
    // A tab opened from elsewhere (a search hit) may not be in the row: the first one takes the focus.
    const entry = shown.includes(active) ? selected : tab === shown[0];
    return (
      <button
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
        className={`relative flex h-8 items-center justify-center gap-[7px] rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
          // Four long names and a fifth: the fifth gives way.
          tab === guest ? 'min-w-0' : 'shrink-0'
        } ${selected ? 'text-notch' : 'text-ink-2 hover:text-ink'} ${
          // Until the pill has been measured the tab is its own pill, so it is never unreadable.
          selected && !pill ? 'bg-ink' : ''
        }`}
      >
        <Icon name={ICONS[tab]} className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{name}</span>
        {(attention[tab] ?? 0) > 0 && !selected && <Dot />}
      </button>
    );
  };

  return (
    <div className="-mx-1 flex h-[34px] items-center justify-between gap-1">
      <div
        ref={row}
        role="tablist"
        aria-label={t('notch.tabs.label')}
        className="relative flex h-full min-w-0 items-center"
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
        {shown.map((tab) => (
          <Fragment key={tab}>
            {tab === guest && !only && (
              <span aria-hidden="true" className="bg-line mx-1.5 h-4 w-px shrink-0" />
            )}
            {tabButton(tab)}
          </Fragment>
        ))}
      </div>
      {others.length > 1 && (
        <DropdownMenu
          label={t(waiting ? 'notch.tabs.moreWaiting' : 'notch.tabs.more')}
          columns={3}
          tabIndex={focusable ? 0 : -1}
          className="text-ink-2 hover:text-ink aria-expanded:text-ink relative flex h-8 shrink-0 items-center gap-[7px] rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors"
          items={[
            ...others.map((tab) => ({
              key: tab,
              label: t(`notch.tabs.${tab}`),
              icon: ICONS[tab],
              count: attention[tab] ?? 0,
              checked: tab === active,
              onSelect: () => onChange(tab),
            })),
            {
              key: 'arrange',
              label: t('notch.tabs.arrange'),
              separatorBefore: true,
              onSelect: onArrange,
            },
          ]}
        >
          <Icon name="more" className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('notch.tabs.more')}</span>
          {waiting && <Dot />}
        </DropdownMenu>
      )}
    </div>
  );
}
