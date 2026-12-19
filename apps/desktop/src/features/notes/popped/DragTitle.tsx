import { useEffect, useRef, useState, type PointerEvent } from 'react';

/** How far (in points) a press on the title must move before it drags the window. */
export const DRAG_THRESHOLD = 4;

/** True once a press has moved far enough from where it started to count as a drag. */
export function movedPastThreshold(
  start: { x: number; y: number },
  now: { x: number; y: number },
  threshold = DRAG_THRESHOLD,
): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) > threshold;
}

interface DragTitleProps {
  value: string;
  placeholder: string;
  /** Accessible name of the field while editing ("Title"). */
  label: string;
  /** Accessible name of the title as a button ("Rename …"). */
  renameLabel: string;
  onChange: (value: string) => void;
  /** Editing ended (Enter, Esc or the focus moved away). */
  onDone: () => void;
  /** Enter: the text below takes the focus. */
  onEnter: () => void;
  /** Starts moving the window (Tauri `startDragging`). */
  onStartDrag: () => void;
}

/**
 * A window title that does not get in the way of moving the window (15E): it shows as text the size
 * of its content, so the rest of the row stays a drag area. Pressing it and moving more than 4 points
 * drags the window; a click (or Enter on it) turns it into a field in place. In the field Enter goes
 * to the text below and Esc puts the title back as it was.
 */
export function DragTitle({
  value,
  placeholder,
  label,
  renameLabel,
  onChange,
  onDone,
  onEnter,
  onStartDrag,
}: DragTitleProps) {
  const [editing, setEditing] = useState(false);
  const press = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const before = useRef(value);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const backToButton = useRef(false);

  useEffect(() => {
    if (editing) {
      field.current?.focus();
      field.current?.select();
    } else if (backToButton.current) {
      backToButton.current = false;
      button.current?.focus();
    }
  }, [editing]);

  const stopEditing = () => {
    setEditing(false);
    onDone();
  };

  if (editing) {
    return (
      <input
        ref={field}
        value={value}
        maxLength={200}
        onChange={(event) => onChange(event.target.value)}
        onBlur={stopEditing}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            stopEditing();
            onEnter();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (value !== before.current) onChange(before.current);
            backToButton.current = true;
            stopEditing();
          }
        }}
        aria-label={label}
        placeholder={placeholder}
        className="placeholder:text-ink-3 min-w-0 flex-1 truncate bg-transparent text-[13px] font-semibold outline-none"
      />
    );
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    press.current = { x: event.clientX, y: event.clientY };
    dragged.current = false;
  };
  const onPointerMove = (event: PointerEvent) => {
    const start = press.current;
    if (!start || !movedPastThreshold(start, { x: event.clientX, y: event.clientY })) return;
    press.current = null;
    dragged.current = true;
    onStartDrag();
  };

  return (
    <button
      ref={button}
      type="button"
      aria-label={renameLabel}
      title={renameLabel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        press.current = null;
      }}
      onClick={() => {
        // The press that moved the window is not a click on the title.
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        before.current = value;
        setEditing(true);
      }}
      className={`hover:bg-sunken/60 max-w-[60%] min-w-0 cursor-default truncate rounded-md px-1.5 py-0.5 text-left text-[13px] font-semibold ${
        value ? '' : 'text-ink-3'
      }`}
    >
      {value || placeholder}
    </button>
  );
}
