import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscape } from '@/lib/useEscape';
import type { DocExport } from './useDocExport';

interface ExportMenuProps {
  exporter: DocExport;
  disabled?: boolean;
}

const ITEMS = ['saveMarkdown', 'copyMarkdown', 'copyRichText', 'openReader'] as const;

/** One button that opens the ways to take a doc out of Pewit. A menu: arrows move, Enter picks, Esc closes. */
export function ExportMenu({ exporter, disabled = false }: ExportMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };
  useEscape(root, () => close(true), open);

  // Opening puts the focus on the first choice.
  useEffect(() => {
    if (open) items.current[0]?.focus();
  }, [open]);

  // A click anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const move = (event: KeyboardEvent, from: number) => {
    const last = ITEMS.length - 1;
    let to: number | null = null;
    if (event.key === 'ArrowDown') to = from === last ? 0 : from + 1;
    else if (event.key === 'ArrowUp') to = from === 0 ? last : from - 1;
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = last;
    if (to === null) return;
    event.preventDefault();
    items.current[to]?.focus();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40"
      >
        {t('export.menu')}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('export.menu')}
          className="bg-raised text-ink border-line absolute top-full right-0 z-30 mt-1 flex w-[230px] flex-col rounded-lg border p-1 shadow-lg"
        >
          {ITEMS.map((item, index) => (
            <button
              key={item}
              ref={(node) => {
                items.current[index] = node;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onKeyDown={(event) => move(event, index)}
              onClick={() => {
                close(true);
                void exporter[item]();
              }}
              className="hover:bg-sunken focus-visible:bg-sunken rounded-md px-2.5 py-1.5 text-left text-[13px]"
            >
              {t(`export.${item}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
