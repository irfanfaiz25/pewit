import { useRef, useState, type PointerEvent } from 'react';
import type { Scene } from './scene';

/** Where a drag began: the pointer, and the place in the track. */
interface Start {
  clientX: number;
  positionMs: number;
}

/**
 * Press and drag on something a look draws, to move through the track. `placeAt` says which place the pointer means.
 * The track itself moves once, when the person lets go; the keyboard and VoiceOver have the slider (`Seek`).
 */
export function useScrub(
  { track, playhead }: Scene,
  placeAt: (event: PointerEvent, start: Start) => number,
) {
  const drag = useRef<{ start: Start; ms: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const { durationMs } = track;
  if (!track.canSeek || durationMs === null) return { dragging: false, handlers: {} };

  const move = (event: PointerEvent) => {
    const now = drag.current;
    if (!now) return;
    const ms = Math.min(durationMs, Math.max(0, placeAt(event, now.start)));
    if (ms === now.ms) return;
    now.ms = ms;
    now.moved = true;
    playhead.preview(ms);
  };
  // macOS can end a drag itself (`pointercancel`): the place reached counts then too.
  const end = () => {
    const now = drag.current;
    drag.current = null;
    setDragging(false);
    if (now?.moved) playhead.seek(now.ms);
  };
  return {
    dragging,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const { positionMs } = playhead;
        drag.current = {
          start: { clientX: event.clientX, positionMs },
          ms: positionMs,
          moved: false,
        };
        setDragging(true);
        move(event);
      },
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}
