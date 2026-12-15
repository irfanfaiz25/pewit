import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useEscape } from '@/lib/useEscape';

export interface DropdownItem {
  key: string;
  label: string;
  onSelect: () => void;
  /** Shows the item as the chosen one of a set (a radio item); leave out for a plain action. */
  checked?: boolean;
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
}

const DEFAULT_BUTTON =
  'text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40';

/**
 * A button that opens a list of choices. A menu: Down or Enter opens it, the arrows, Home and End
 * move, Enter picks, Esc closes and gives the focus back, a click elsewhere closes it.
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
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };
  useEscape(root, () => close(true), open);

  // Opening puts the focus on the chosen item, or on the first one.
  useEffect(() => {
    if (!open) return;
    const chosen = items.findIndex((item) => item.checked);
    entries.current[chosen >= 0 ? chosen : 0]?.focus();
    // Only when it opens: a re-render with new items must not steal the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const move = (event: KeyboardEvent, from: number) => {
    const last = items.length - 1;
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
        onClick={() => setOpen((current) => !current)}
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
          aria-label={label}
          className={`bg-raised text-ink border-line absolute top-full z-30 mt-1 flex min-w-[170px] max-w-[260px] flex-col rounded-lg border p-1 shadow-lg ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          {items.map((item, index) => (
            <button
              key={item.key}
              ref={(node) => {
                entries.current[index] = node;
              }}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              tabIndex={-1}
              onKeyDown={(event) => move(event, index)}
              onClick={() => {
                close(true);
                item.onSelect();
              }}
              className={`hover:bg-sunken focus-visible:bg-sunken flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[13px] ${
                item.checked ? 'font-semibold' : ''
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.checked && (
                <span aria-hidden="true" className="text-clay-text">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
