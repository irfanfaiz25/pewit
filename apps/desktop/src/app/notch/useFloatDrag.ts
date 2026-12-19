import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { NotchApi } from '@/lib/ipc/notch';

/** How far (px) the pointer must travel before a press on the pill is a drag and not a click. */
export const DRAG_START_PX = 4;

interface Drag {
  pointer: number;
  /** `screenX` when the pointer went down: the window moves with the pill, `screenX` does not. */
  startX: number;
  /** The pill's place when the pointer went down. */
  startOffset: number;
  moved: boolean;
  /** The place the pointer asks for now. */
  offset: number;
  frame: number | undefined;
}

/**
 * Lets the person slide the floating pill along the top of the screen (D-112). A press that moves
 * more than a few pixels is a drag: the pill follows the pointer, at most once per frame, and the
 * place is saved when the pointer is released. A press that does not move stays a click, and the
 * click that follows a drag is swallowed (`wasDragged`).
 *
 * `enabled` is false on a Mac with a notch, which cannot be moved. `offset` is where the pill
 * rests, from the layout.
 */
export function useFloatDrag(api: Pick<NotchApi, 'floatTo'>, enabled: boolean, offset: number) {
  const rest = useRef(offset);
  useEffect(() => {
    rest.current = offset;
  }, [offset]);
  const drag = useRef<Drag | null>(null);
  const swallow = useRef(false);

  // A drag cut short by the panel going away must not leave a frame waiting.
  useEffect(
    () => () => {
      if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
    },
    [],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0) return;
      drag.current = {
        pointer: event.pointerId,
        startX: event.screenX,
        startOffset: rest.current,
        moved: false,
        offset: rest.current,
        frame: undefined,
      };
      // The window moves under the pointer; keep the events coming to the pill meanwhile.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.pointer) return;
      const travel = event.screenX - current.startX;
      if (!current.moved && Math.abs(travel) < DRAG_START_PX) return;
      current.moved = true;
      current.offset = current.startOffset + travel;
      if (current.frame !== undefined) return;
      current.frame = requestAnimationFrame(() => {
        current.frame = undefined;
        void api.floatTo(current.offset, false).catch(() => {});
      });
    },
    [api],
  );

  const onPointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.pointer) return;
      drag.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (current.frame !== undefined) cancelAnimationFrame(current.frame);
      if (!current.moved) return;
      rest.current = current.offset;
      // The click that follows the release belongs to the drag.
      swallow.current = true;
      setTimeout(() => {
        swallow.current = false;
      }, 0);
      void api.floatTo(current.offset, true).catch(() => {});
    },
    [api],
  );

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    },
    /** Whether the click that is being handled ends a drag, and so is not a click. */
    wasDragged: () => swallow.current,
  };
}
