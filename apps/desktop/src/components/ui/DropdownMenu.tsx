import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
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
}: DropdownMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The key of the second level on show, if any.
  const [level, setLevel] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);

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
  // be picked.
  useEffect(() => {
    if (!open) return;
    const chosen = shown.findIndex((item) => item.checked && !item.checkbox);
    const first = shown.findIndex((item) => !item.disabled && item.key !== '__back');
    entries.current[chosen >= 0 ? chosen : Math.max(first, 0)]?.focus();
    // Only when it opens or the level changes: a re-render with new items must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, level]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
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
      {open && (
        <div
          role="menu"
          aria-label={parent ? parent.label : label}
          className={`bg-raised text-ink border-line absolute top-full z-30 mt-1 flex max-h-[320px] max-w-[260px] min-w-[170px] flex-col overflow-y-auto rounded-lg border p-1 shadow-lg ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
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
                <span className="truncate">
                  {item.key === '__back' ? `‹ ${item.label}` : item.label}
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
        </div>
      )}
    </div>
  );
}
