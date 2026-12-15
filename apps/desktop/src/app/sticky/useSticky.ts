import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { StickyApi, StickyInfo } from '@/lib/ipc/sticky';

/** How far one arrow key press resizes the panel (keyboard access for the resize grip). */
export const KEYBOARD_RESIZE_STEP = 16;

/** The size to ask for while the grip is dragged: the start size plus how far the pointer moved. */
export function resizeTarget(
  start: { width: number; height: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
): { width: number; height: number } {
  return { width: start.width + (to.x - from.x), height: start.height + (to.y - from.y) };
}

export interface StickyController {
  info: StickyInfo | null;
  /** True while the panel is the key window; it lies a little crooked when it is not. */
  focused: boolean;
  /** True while the grip is being dragged. */
  resizing: boolean;
  /** Milliseconds from the global shortcut to the first painted frame (development display). */
  shortcutMs: number | null;
  togglePinned: () => void;
  hide: () => void;
  gripProps: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
}

/**
 * State of the sticky panel: its size and pin, whether it has focus, resizing with the grip (with
 * the pointer or the arrow keys), and the shortcut latency. Rust owns the real frame and its limits.
 */
export function useSticky(api: StickyApi): StickyController {
  const [info, setInfo] = useState<StickyInfo | null>(null);
  const [focused, setFocused] = useState(true);
  const [resizing, setResizing] = useState(false);
  const [shortcutMs, setShortcutMs] = useState<number | null>(null);

  const drag = useRef<{
    pointer: { x: number; y: number };
    size: { width: number; height: number };
  } | null>(null);
  const inFlight = useRef(false);
  const queued = useRef<{ width: number; height: number } | null>(null);

  useEffect(() => {
    let active = true;
    void api.state().then((value) => {
      if (active) setInfo(value);
    });
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Esc hides the panel.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') void api.hide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [api]);

  // After the shortcut showed the panel, report the first painted frame to measure the latency.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onShown(() => {
        requestAnimationFrame(() => {
          void api.reportVisible().then((ms) => {
            if (ms !== null) setShortcutMs(ms);
          });
        });
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [api]);

  /** Sends one resize at a time; while one is in flight only the latest request is kept. */
  const requestSize = useCallback(
    (size: { width: number; height: number }) => {
      queued.current = size;
      if (inFlight.current) return;
      inFlight.current = true;
      void (async () => {
        try {
          while (queued.current) {
            const next = queued.current;
            queued.current = null;
            const [width, height] = await api.resize(next.width, next.height);
            setInfo((current) => (current ? { ...current, width, height } : current));
          }
          // The resize burst is over: keep the panel on the screen if it grew past an edge.
          if (!drag.current) {
            const [width, height] = await api.settle();
            setInfo((current) => (current ? { ...current, width, height } : current));
          }
        } catch {
          queued.current = null; // the panel is gone or refused; the next drag starts fresh
        } finally {
          inFlight.current = false;
        }
      })();
    },
    [api],
  );

  const togglePinned = useCallback(() => {
    if (!info) return;
    const next = !info.pinned;
    setInfo({ ...info, pinned: next });
    void api
      .setPinned(next)
      .catch(() => setInfo((current) => (current ? { ...current, pinned: !next } : current)));
  }, [api, info]);

  const hide = useCallback(() => void api.hide(), [api]);

  const gripProps: StickyController['gripProps'] = {
    onPointerDown: (event) => {
      if (!info) return;
      // preventDefault stops text selection while dragging but also stops the click from focusing
      // the grip, so focus it by hand: the arrow keys then work right after a click.
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {
        pointer: { x: event.screenX, y: event.screenY },
        size: { width: info.width, height: info.height },
      };
      setResizing(true);
    },
    onPointerMove: (event) => {
      const start = drag.current;
      if (!start) return;
      requestSize(resizeTarget(start.size, start.pointer, { x: event.screenX, y: event.screenY }));
    },
    onPointerUp: (event) => {
      drag.current = null;
      setResizing(false);
      // Settle even when the last resize had already finished before the pointer was released.
      if (!inFlight.current) {
        void api.settle().then(([width, height]) => {
          setInfo((current) => (current ? { ...current, width, height } : current));
        });
      }
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    onPointerCancel: () => {
      drag.current = null;
      setResizing(false);
    },
    onKeyDown: (event) => {
      if (!info) return;
      const step = KEYBOARD_RESIZE_STEP;
      const delta: Record<string, [number, number]> = {
        ArrowRight: [step, 0],
        ArrowLeft: [-step, 0],
        ArrowDown: [0, step],
        ArrowUp: [0, -step],
      };
      const change = delta[event.key];
      if (!change) return;
      event.preventDefault();
      requestSize({ width: info.width + change[0], height: info.height + change[1] });
    },
  };

  return { info, focused, resizing, shortcutMs, togglePinned, hide, gripProps };
}
