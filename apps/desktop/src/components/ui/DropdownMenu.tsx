import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useOverlay } from '@/lib/overlays';
import { useEscape } from '@/lib/useEscape';
import { Icon, type IconName } from './Icon';
import { useMenuPlace } from './menuPlace';

export interface DropdownItem {
  key: string;
  label: string;
  /** What picking it does; an item with `items` opens them instead. */
  onSelect?: () => void;
  /**
   * Shows the item as the chosen one of a set (a radio item), or as on or off when `checkbox` is
   * set; leave out for a plain action.
   */
  checked?: boolean;
  /** `checked` is an on/off switch of its own (a checkbox item) rather than one of a set. */
  checkbox?: boolean;
  /** A short key hint shown at the end (for example "⌘D"); it is decorative. */
  hint?: string;
  /** The same keys for assistive technology (`aria-keyshortcuts`, for example "Meta+D"). */
  keyshortcuts?: string;
  /** Draws a line above the item, to group the ones below it. */
  separatorBefore?: boolean;
  disabled?: boolean;
  /** A second level: picking the item shows these, with a way back. */
  items?: readonly DropdownItem[];
  /** A small colour dot before the label (a CSS colour, for example a token's `var(...)`). */
  swatch?: string;
  /** An icon above the label, in a menu with `columns`. */
  icon?: IconName;
  /** How many things wait behind the item, in a menu with `columns`. */
  count?: number;
}

/** Lets the owner open the menu from a key press, optionally on one of its second levels. */
export interface DropdownMenuHandle {
  open: (submenu?: string) => void;
}

interface DropdownMenuProps {
  /** Accessible name of the menu (and of the button when it shows no text of its own). */
  label: string;
  /** What the button shows: text, an icon, or both. */
  children: ReactNode;
  items: readonly DropdownItem[];
  disabled?: boolean;
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end';
  /** Classes of the button. */
  className?: string;
  /** An id for the button (so a panel can be labelled by it). */
  id?: string;
  /** Called with the button when it is mounted, for callers that move focus to it. */
  buttonRef?: (node: HTMLButtonElement | null) => void;
  /** Tooltip of the button. */
  title?: string;
  controlRef?: RefObject<DropdownMenuHandle | null>;
  /** For a button that is one stop of a toolbar's arrow-key row. */
  tabIndex?: number;
  onFocus?: () => void;
  /** Lays the items out as tiles, this many in a row. An item with `separatorBefore` has a row of its own. */
  columns?: number;
}

const DEFAULT_BUTTON =
  'text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40';

function roleOf(item: DropdownItem) {
  if (item.checked === undefined) return 'menuitem';
  return item.checkbox ? 'menuitemcheckbox' : 'menuitemradio';
}

/**
 * A button that opens a list of choices. A menu: Down or Enter opens it, the arrows, Home and End
 * move, Enter picks, Esc closes and gives the focus back, a click elsewhere closes it. An item
 * with `items` opens a second level in place (Right or Enter opens it, Left or "Back" returns).
 *
 * The menu is drawn at the top of the page (a portal with a fixed position), so a scrolling list
 * never cuts it off, and it opens upwards when there is no room below.
 */
export function DropdownMenu({
  label,
  children,
  items,
  disabled = false,
  align = 'end',
  className = DEFAULT_BUTTON,
  id,
  buttonRef,
  title,
  controlRef,
  tabIndex,
  onFocus,
  columns,
}: DropdownMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The key of the second level on show, if any.
  const [level, setLevel] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);
  const menu = useRef<HTMLDivElement>(null);

  const parent = level === null ? undefined : items.find((item) => item.key === level);
  const back: DropdownItem | undefined = parent
    ? { key: '__back', label: t('menu.back'), onSelect: () => setLevel(null) }
    : undefined;
  const shown: readonly DropdownItem[] = parent?.items
    ? [...(back ? [back] : []), ...parent.items]
    : items;

  const close = (returnFocus: boolean) => {
    setOpen(false);
    setLevel(null);
    if (returnFocus) trigger.current?.focus();
  };

  const place = useMenuPlace({
    open,
    button: trigger,
    menu,
    align,
    size: `${level}/${items.length}`,
  });
  useEscape(root, () => close(true), open);
  useOverlay(open);

  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      open: (submenu) => {
        setLevel(submenu ?? null);
        setOpen(true);
      },
    };
    return () => {
      controlRef.current = null;
    };
  }, [controlRef]);

  // Opening (or changing level) puts the focus on the chosen item, or on the first one that can
  // be picked. Only once the menu has its place: until then it is hidden, and a browser does not
  // focus what is hidden, so the arrows did nothing and Esc went to the panel behind it.
  const placed = place !== null;
  useEffect(() => {
    if (!open || !placed) return;
    const chosen = shown.findIndex((item) => item.checked && !item.checkbox);
    const first = shown.findIndex((item) => !item.disabled && item.key !== '__back');
    entries.current[chosen >= 0 ? chosen : Math.max(first, 0)]?.focus();
    // Only when it opens or the level changes: a re-render with new items must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed, level]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !menu.current?.contains(target)) {
        setOpen(false);
        setLevel(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const pick = (item: DropdownItem) => {
    if (item.disabled) return;
    if (item.items) {
      setLevel(item.key);
      return;
    }
    if (item.key === '__back') {
      item.onSelect?.();
      return;
    }
    close(true);
    item.onSelect?.();
  };

  const move = (event: KeyboardEvent, from: number) => {
    const item = shown[from];
    if (event.key === 'ArrowRight' && item?.items) {
      event.preventDefault();
      setLevel(item.key);
      return;
    }
    if (event.key === 'ArrowLeft' && level !== null) {
      event.preventDefault();
      setLevel(null);
      return;
    }
    const last = shown.length - 1;
    let to: number | null = null;
    // Among tiles, down and up go to the next row; a row of its own is one step away from the tiles.
    const down =
      columns && !item?.separatorBefore ? Math.min(columns, Math.max(last - from, 1)) : 1;
    const up = columns && !item?.separatorBefore && from >= columns ? columns : 1;
    if (event.key === 'ArrowDown') to = from === last ? 0 : from + down;
    else if (event.key === 'ArrowUp') to = from === 0 ? last : from - up;
    else if (columns && event.key === 'ArrowRight') to = from === last ? 0 : from + 1;
    else if (columns && event.key === 'ArrowLeft') to = from === 0 ? last : from - 1;
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = last;
    if (to === null) return;
    event.preventDefault();
    entries.current[to]?.focus();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={(node) => {
          trigger.current = node;
          buttonRef?.(node);
        }}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={title}
        tabIndex={tabIndex}
        onFocus={onFocus}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={className}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            tabIndex={-1}
            aria-label={parent ? parent.label : label}
            onKeyDown={(event) => {
              // The menu lives outside the button's element, so its Escape is handled here; it must
              // not reach the panel, which would close.
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              close(true);
            }}
            style={{
              ...(place ?? { left: 0, top: 0, visibility: 'hidden' }),
              ...(columns && { gridTemplateColumns: `repeat(${columns}, 1fr)` }),
            }}
            className={`bg-raised text-ink border-line fixed z-50 overflow-y-auto border shadow-lg ${
              columns
                ? 'grid w-[324px] gap-1 rounded-2xl p-2'
                : 'flex max-w-[260px] min-w-[170px] flex-col rounded-lg p-1'
            }`}
          >
            {shown.map((item, index) => (
              <div
                key={item.key}
                role="none"
                className={`flex flex-col ${columns && item.separatorBefore ? 'col-span-full' : ''}`}
              >
                {item.separatorBefore && index > 0 && (
                  <div role="separator" className="bg-line mx-1 my-1 h-px" />
                )}
                <button
                  ref={(node) => {
                    entries.current[index] = node;
                  }}
                  type="button"
                  role={roleOf(item)}
                  aria-checked={item.checked}
                  aria-haspopup={item.items ? 'menu' : undefined}
                  aria-disabled={item.disabled || undefined}
                  aria-keyshortcuts={item.keyshortcuts}
                  tabIndex={-1}
                  onKeyDown={(event) => move(event, index)}
                  onClick={() => pick(item)}
                  // The number is said with the name.
                  aria-label={
                    item.count
                      ? t('menu.withCount', { name: item.label, count: item.count })
                      : undefined
                  }
                  className={`hover:bg-sunken focus-visible:bg-sunken ${
                    item.icon
                      ? `relative flex h-16 flex-col items-center justify-center gap-1.5 rounded-xl text-[12px] ${item.checked ? 'bg-sunken' : ''}`
                      : `flex items-center gap-3 rounded-md px-2.5 py-1.5 text-left text-[13px] ${columns ? 'text-ink-2 justify-center' : 'justify-between'}`
                  } ${
                    item.checked && !item.checkbox ? 'font-semibold' : ''
                  } ${item.disabled ? 'opacity-40' : ''} ${item.key === '__back' ? 'text-ink-2' : ''}`}
                >
                  {item.icon && (
                    <span className="relative">
                      <Icon name={item.icon} className="h-4 w-4" aria-hidden="true" />
                      {Boolean(item.count) && (
                        <span className="bg-clay text-on-clay absolute bottom-1.5 left-2.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10.5px] font-bold tabular-nums">
                          {item.count}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="flex max-w-full min-w-0 items-center gap-2">
                    {item.swatch && (
                      <span
                        aria-hidden="true"
                        className="border-line h-3 w-3 shrink-0 rounded-full border"
                        style={{ background: item.swatch }}
                      />
                    )}
                    <span className="truncate">
                      {item.key === '__back' ? `‹ ${item.label}` : item.label}
                    </span>
                  </span>
                  {!columns && (
                    <span aria-hidden="true" className="flex shrink-0 items-center gap-2">
                      {item.hint && (
                        <span className="text-ink-3 font-mono text-[11px]">{item.hint}</span>
                      )}
                      {item.checked && <span className="text-clay-text">✓</span>}
                      {item.items && <span className="text-ink-3">›</span>}
                    </span>
                  )}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
