import { useCallback, useEffect, useRef, type WheelEvent as ReactWheelEvent } from 'react';
import type { NotchState } from '@/lib/ipc/notch';
import { SWIPE_START, scrollsFurther, swipeStep } from './swipe';

/** `webkitDirectionInvertedFromDevice` is WebKit's name for "natural scrolling is on". */
type WebKitWheel = WheelEvent & { webkitDirectionInvertedFromDevice?: boolean };

interface SwipeOptions {
  /** The setting "Swipe to open and close" (D-111). */
  enabled: boolean;
  /** What the person sees now. */
  visual: NotchState;
  open: () => void;
  close: () => void;
}

/**
 * Turns the page's wheel events into the swipes of D-111: down over the closed notch or the peek
 * opens the panel, up over the open panel closes it, unless a list under the fingers can still
 * scroll that way. Returns the handler for the root element's `onWheel`.
 */
export function useSwipe({ enabled, visual, open, close }: SwipeOptions) {
  const options = useRef({ enabled, visual, open, close });
  useEffect(() => {
    options.current = { enabled, visual, open, close };
  }, [enabled, visual, open, close]);
  const state = useRef(SWIPE_START);

  return useCallback((event: ReactWheelEvent) => {
    const { enabled: on, visual: shown, open: openPanel, close: closePanel } = options.current;
    const closed = shown === 'collapsed' || shown === 'pill' || shown === 'peek';
    if (!on || (!closed && shown !== 'expanded')) return;
    const native = event.nativeEvent as WebKitWheel;
    const step = swipeStep(state.current, {
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      // The Mac default, when the page cannot tell.
      inverted: native.webkitDirectionInvertedFromDevice ?? true,
      time: event.timeStamp,
      scrolls: shown === 'expanded' && scrollsFurther(event.target, event.deltaY),
    });
    state.current = step.state;
    if (step.swipe === 'down' && closed) openPanel();
    else if (step.swipe === 'up' && shown === 'expanded') closePanel();
  }, []);
}
