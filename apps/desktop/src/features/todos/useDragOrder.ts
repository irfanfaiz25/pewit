import { useEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { prefersReducedMotion } from '@/lib/motion';
import { clampOffset, restingOffset, scrollStep, slotAt, stepAside, type Box } from './dragOrder';

/** A press becomes a drag after this many px, so a click on a title still opens it. */
const THRESHOLD = 5;
/** How long a dropped row takes to come to rest; matches the token `--motion-fast` that draws it. */
const SETTLE_MS = 140;
/** Parts of a row that keep their own press. The title is a button too, but a row is mostly title. */
const OWN_PRESS = 'button:not([data-todo-title]), input, textarea, select, a, [role="menu"]';

interface DragOrderOptions {
  list: RefObject<HTMLUListElement | null>;
  enabled: boolean;
  /** Which rows are in the list, in order. A change from elsewhere during a drag ends it. */
  order: string;
  /** The row was dropped right after another one (`null` = first). */
  onDrop: (id: string, after: string | null) => void;
}

/**
 * Drags a row of a list to another place with the pointer (U-028). The items of the list carry `data-todo-id`, and those
 * that can be dragged `data-movable`. The row follows the pointer, the others step aside to show where it lands, the list
 * scrolls at its edges, and Esc puts everything back. Only `transform` changes, straight on the elements, so the list does
 * not render again until the drop. The keyboard has its own way (Alt+arrows).
 */
export function useDragOrder({ list, enabled, order, onDrop }: DragOrderOptions) {
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  }, [onDrop]);

  useEffect(() => {
    const element = list.current;
    if (!element || !enabled) return;
    let stop: (() => void) | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (stop || event.button !== 0 || event.metaKey || event.shiftKey || event.ctrlKey) return;
      if (!(event.target instanceof Element) || event.target.closest(OWN_PRESS)) return;
      const row = event.target.closest<HTMLElement>('[data-movable]');
      if (!row) return;
      stop = follow(element, row, event, {
        onDrop: (id, after) => drop.current(id, after),
        onEnd: () => {
          stop = null;
        },
      });
    };
    element.addEventListener('pointerdown', onPointerDown);
    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      stop?.();
    };
  }, [list, enabled, order]);
}

/** Follows one press until it ends; returns what ends it at once and puts everything back. */
function follow(
  list: HTMLElement,
  row: HTMLElement,
  press: PointerEvent,
  { onDrop, onEnd }: { onDrop: DragOrderOptions['onDrop']; onEnd: () => void },
): () => void {
  const scrolledAtPress = list.scrollTop;
  let items: HTMLElement[] = [];
  let boxes: Box[] = [];
  let from = -1;
  let slot = -1;
  let pointer = press.clientY;
  let frame = 0;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const begin = () => {
    const all = rowsOf(list);
    // Completed todos and "show more" stay under the rows that can be moved.
    const last = all.map((item) => item.hasAttribute('data-movable')).lastIndexOf(true);
    items = all.slice(0, last + 1);
    boxes = items.map((item) => {
      const { top, height } = item.getBoundingClientRect();
      return { top: top + list.scrollTop, height };
    });
    from = slot = items.indexOf(row);
    row.setPointerCapture?.(press.pointerId);
    list.dataset.sorting = '';
    row.dataset.dragging = '';
    frame = requestAnimationFrame(scroll);
  };

  const draw = () => {
    const wanted = pointer - press.clientY + list.scrollTop - scrolledAtPress;
    const offset = clampOffset(boxes, from, wanted);
    row.style.transform = `translateY(${offset}px)`;
    const next = slotAt(boxes, from, offset);
    if (next === slot) return;
    slot = next;
    items.forEach((item, index) => {
      if (index === from) return;
      const aside = stepAside(boxes, from, slot, index);
      item.style.transform = aside === 0 ? '' : `translateY(${aside}px)`;
    });
  };

  const scroll = () => {
    const { top, bottom } = list.getBoundingClientRect();
    const step = scrollStep(pointer, top, bottom);
    const before = list.scrollTop;
    if (step !== 0) list.scrollTop += step;
    if (list.scrollTop !== before) draw();
    frame = requestAnimationFrame(scroll);
  };

  const unlisten = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', onKey, true);
    cancelAnimationFrame(frame);
  };

  /** Everything back as it was drawn before, without a transition: the new order (if any) takes over in the same frame. */
  const clear = () => {
    unlisten();
    clearTimeout(settling);
    delete list.dataset.sorting;
    delete row.dataset.dragging;
    delete row.dataset.settling;
    for (const item of items) item.style.transform = '';
    onEnd();
  };

  const cancel = () => clear();

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    pointer = event.clientY;
    if (from < 0) {
      if (Math.hypot(event.clientX - press.clientX, pointer - press.clientY) < THRESHOLD) return;
      begin();
    }
    draw();
  };

  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    if (from < 0) return clear();
    swallowClick(true);
    unlisten();
    const id = row.dataset.todoId;
    const after = todoAbove(
      items.filter((item) => item !== row),
      slot - 1,
    );
    const moved = slot !== from;
    row.dataset.settling = '';
    row.style.transform = `translateY(${restingOffset(boxes, from, slot)}px)`;
    settling = setTimeout(
      () => {
        clear();
        // In the same frame as `clear`, so the row is never drawn at its old place.
        if (moved && id) flushSync(() => onDrop(id, after));
      },
      prefersReducedMotion() ? 0 : SETTLE_MS,
    );
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || from < 0) return;
    // This Esc is about the drag; the panel stays open.
    event.preventDefault();
    event.stopImmediatePropagation();
    swallowClick(false);
    clear();
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', onKey, true);
  return clear;
}

/** The release that ends a drag is also a click on the title under it; that one must not open the todo. */
function swallowClick(released: boolean) {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  // The click comes right after the release, before any timer.
  const release = () => setTimeout(() => window.removeEventListener('click', stop, true), 0);
  window.addEventListener('click', stop, true);
  if (released) release();
  else window.addEventListener('pointerup', release, { capture: true, once: true });
}

/** The items of the list. A panel may wrap each one to animate it in, and a todo being edited has a list of its own. */
function rowsOf(list: HTMLElement): HTMLElement[] {
  return [...list.querySelectorAll('li')].filter((row) => !row.parentElement?.closest('li'));
}

/** The last todo at or above `index`; items without one (the line at now) are passed over. */
function todoAbove(items: readonly HTMLElement[], index: number): string | null {
  for (let at = index; at >= 0; at -= 1) {
    const id = items[at]?.dataset.todoId;
    if (id) return id;
  }
  return null;
}
