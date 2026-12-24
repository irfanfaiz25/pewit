import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useEscape } from '@/lib/useEscape';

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
}

const DEFAULT_BUTTON =
  'text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40';

/** Room kept between the menu and the window's edges, and between the menu and its button. */
const EDGE = 8;
const GAP = 4;
/** The tallest a menu grows before it scrolls. */
const MAX_HEIGHT = 320;

/**
 * Where the menu goes, in window coordinates: under the button, or above it when there is more
 * room there and not enough below; lined up with the button's chosen edge and kept on screen.
 */
export function menuPlacement(
  button: { top: number; bottom: number; left: number; right: number },
  menu: { width: number; height: number },
  window: { width: number; height: number },
  align: 'start' | 'end',
): CSSProperties {
  const below = window.height - button.bottom - GAP - EDGE;
  const above = button.top - GAP - EDGE;
  const up = menu.height > below && above > below;
  const wanted = align === 'end' ? button.right - menu.width : button.left;
  const left = Math.max(EDGE, Math.min(wanted, window.width - menu.width - EDGE));
  const maxHeight = Math.max(0, Math.min(MAX_HEIGHT, up ? above : below));
  return up
    ? { left, bottom: window.height - button.top + GAP, maxHeight }
    : { left, top: button.bottom + GAP, maxHeight };
}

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
}: DropdownMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The key of the second level on show, if any.
  const [level, setLevel] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);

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
    setPlace(null);
    if (returnFocus) trigger.current?.focus();
  };

  // Placed before it is painted, and again when the window or a list around it moves.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const button = trigger.current?.getBoundingClientRect();
      const node = menu.current;
      if (!button || !node) return;
      setPlace(
        menuPlacement(
          button,
          { width: node.offsetWidth, height: node.scrollHeight },
          { width: window.innerWidth, height: window.innerHeight },
          align,
        ),
      );
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, level, align, items.length]);
  useEscape(root, () => close(true), open);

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
        setPlace(null);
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
    if (event.key === 'ArrowDown') to = from === last ? 0 : from + 1;
    else if (event.key === 'ArrowUp') to = from === 0 ? last : from - 1;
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
            style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
            className="bg-raised text-ink border-line fixed z-50 flex max-w-[260px] min-w-[170px] flex-col overflow-y-auto rounded-lg border p-1 shadow-lg"
          >
            {shown.map((item, index) => (
              <div key={item.key} role="none" className="flex flex-col">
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
                  className={`hover:bg-sunken focus-visible:bg-sunken flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[13px] ${
                    item.checked && !item.checkbox ? 'font-semibold' : ''
                  } ${item.disabled ? 'opacity-40' : ''} ${item.key === '__back' ? 'text-ink-2' : ''}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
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
                  <span aria-hidden="true" className="flex shrink-0 items-center gap-2">
                    {item.hint && (
                      <span className="text-ink-3 font-mono text-[11px]">{item.hint}</span>
                    )}
                    {item.checked && <span className="text-clay-text">✓</span>}
                    {item.items && <span className="text-ink-3">›</span>}
                  </span>
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
