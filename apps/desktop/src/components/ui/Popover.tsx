import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useOverlay } from '@/lib/overlays';
import { useMenuPlace } from './menuPlace';

interface PopoverProps {
  /** Accessible name of the button and of what it opens. */
  label: string;
  /** What the button shows. */
  button: ReactNode;
  /** Classes of the button. */
  className: string;
  /** What is in it; it can close the box with `usePopoverClose`. */
  children: ReactNode;
}

const CloseContext = createContext<() => void>(() => {});

/** Closes the popover this stands in, and gives the focus back to its button. */
export const usePopoverClose = (): (() => void) => useContext(CloseContext);

const REACHABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled)';

const reachable = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(REACHABLE)].filter((node) => node.tabIndex >= 0);

/**
 * A button that opens a small box with choices and fields, which a menu cannot hold. The arrows go through the choices
 * (`Choice`), Tab through everything and around, Esc and a click elsewhere close it. Drawn at the top of the page like a menu,
 * so no panel cuts it off.
 */
export function Popover({ label, button, className, children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const place = useMenuPlace({ open, button: trigger, menu: box, align: 'start', size: height });
  useOverlay(open);

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  const placed = place !== null;
  useEffect(() => {
    if (!placed || !box.current) return;
    const chosen = box.current.querySelector<HTMLElement>('[data-choice][aria-pressed="true"]');
    (chosen ?? reachable(box.current)[0])?.focus();
  }, [placed]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !box.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  // What is in it may grow (a calendar), and then it needs another place.
  useEffect(() => {
    if (!open || !inside.current || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver((entries) =>
      setHeight(Math.round(entries[0]?.contentRect.height ?? 0)),
    );
    watch.observe(inside.current);
    return () => watch.disconnect();
  }, [open]);

  useEffect(() => {
    const node = box.current;
    if (!open || !node) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // It must not reach the view or the panel behind it.
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      const step = (among: HTMLElement[], by: number) => {
        const at = among.indexOf(event.target as HTMLElement);
        if (at < 0) return;
        event.preventDefault();
        among[(at + by + among.length) % among.length]?.focus();
      };
      const all = reachable(node);
      if (event.key === 'Tab') {
        const edge = event.shiftKey ? all[0] : all[all.length - 1];
        if (event.target === edge) step(all, event.shiftKey ? -1 : 1);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        step(
          all.filter((one) => 'choice' in one.dataset),
          event.key === 'ArrowDown' ? 1 : -1,
        );
      }
    };
    node.addEventListener('keydown', onKeyDown);
    return () => node.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((now) => !now)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || open) return;
          event.preventDefault();
          setOpen(true);
        }}
        className={className}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div
            ref={box}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
            className="bg-raised text-ink border-line fixed z-50 w-[250px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border shadow-lg"
          >
            <div ref={inside} className="flex flex-col p-1.5">
              <CloseContext value={close}>{children}</CloseContext>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

interface ChoiceProps {
  label: string;
  /** Said at the end in a quieter colour: the day a word stands for. */
  hint?: string;
  /** Leave out for a plain action ("No date"). */
  chosen?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** One line of a popover to pick. */
export function Choice({ label, hint, chosen, disabled, onSelect }: ChoiceProps) {
  return (
    <button
      type="button"
      data-choice=""
      aria-pressed={chosen}
      disabled={disabled}
      onClick={onSelect}
      className={`ring-inset hover:bg-ink/10 focus-visible:bg-ink/10 flex min-h-8 shrink-0 items-center justify-between gap-3 rounded-lg px-2.5 text-left text-[13px] disabled:opacity-40 ${
        chosen ? 'bg-ink/10 font-semibold' : ''
      }`}
    >
      <span className="min-w-0">{label}</span>
      {hint && (
        <span className="text-ink-2 shrink-0 text-[12px] font-normal tabular-nums">{hint}</span>
      )}
    </button>
  );
}

/** The line between groups of a popover. */
export function PopoverLine() {
  return <div role="separator" className="bg-line mx-1 my-1 h-px shrink-0" />;
}
