import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useOverlay } from '@/lib/overlays';
import { useReducedMotion } from '@/lib/motion';

/** The largest table the picker offers; bigger ones grow with Tab and the table bar. */
export const PICKER_SIZE = 8;
const EDGE = 8;
const GAP = 4;

interface TablePickerProps {
  /** What it opens under (a toolbar button, or the `/` in the text). */
  anchor: { left: number; top: number; bottom: number };
  /** `rows` counts the header row. */
  onPick: (rows: number, cols: number) => void;
  onClose: () => void;
}

/**
 * The size of a new table (15D): a grid of up to 8 × 8 cells; hovering or the arrow keys choose,
 * a click or Enter inserts, Esc closes. 3 × 3 (a header and two rows) is chosen when it opens.
 */
export function TablePicker({ anchor, onPick, onClose }: TablePickerProps) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [size, setSize] = useState({ rows: 3, cols: 3 });
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useOverlay(true);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.focus();
    const height = element.offsetHeight;
    const below = anchor.bottom + GAP;
    const top =
      below + height <= window.innerHeight - EDGE
        ? below
        : Math.max(EDGE, anchor.top - GAP - height);
    const left = Math.max(
      EDGE,
      Math.min(anchor.left, window.innerWidth - EDGE - element.offsetWidth),
    );
    setPlace({ left, top });
  }, [anchor]);

  const clamp = (value: number) => Math.max(1, Math.min(PICKER_SIZE, value));
  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, [number, number]> = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      setSize((old) => ({
        rows: Math.max(2, clamp(old.rows + move[0])),
        cols: clamp(old.cols + move[1]),
      }));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPick(size.rows, size.cols);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const label = t('editor.table.size', { cols: size.cols, rows: size.rows });
  return createPortal(
    <>
      {/* A press outside closes it. */}
      <div aria-hidden className="fixed inset-0 z-40" onMouseDown={onClose} />
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={t('editor.table.picker')}
        aria-valuetext={label}
        aria-valuenow={size.rows * PICKER_SIZE + size.cols}
        aria-valuemin={1}
        aria-valuemax={PICKER_SIZE * PICKER_SIZE + PICKER_SIZE}
        onKeyDown={onKeyDown}
        style={{
          left: place?.left ?? 0,
          top: place?.top ?? 0,
          visibility: place ? 'visible' : 'hidden',
        }}
        className={`bg-raised text-ink border-line fixed z-50 flex flex-col gap-2 rounded-lg border p-2 shadow-lg outline-none ${
          reduced ? '' : 'float-in'
        }`}
      >
        <div
          className="grid gap-0.5"
          style={{ gridTemplateColumns: `repeat(${PICKER_SIZE}, 1rem)` }}
        >
          {Array.from({ length: PICKER_SIZE * PICKER_SIZE }, (_, index) => {
            const row = Math.floor(index / PICKER_SIZE) + 1;
            const col = (index % PICKER_SIZE) + 1;
            const on = row <= size.rows && col <= size.cols;
            return (
              <div
                key={index}
                aria-hidden
                onMouseEnter={() => setSize({ rows: Math.max(2, row), cols: col })}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onPick(Math.max(2, row), col);
                }}
                className={`h-4 w-4 rounded-[3px] border ${
                  on ? 'border-clay-text bg-clay-soft' : 'border-line bg-sunken'
                }`}
              />
            );
          })}
        </div>
        <p aria-hidden className="text-ink-2 text-center font-mono text-[11px]">
          {size.cols} × {size.rows}
        </p>
      </div>
    </>,
    document.body,
  );
}
