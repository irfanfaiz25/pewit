import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { NotchApi, NotchLayout, NotchState } from '@/lib/ipc/notch';

/** Time the shape needs to shrink before the native window is resized (see DESIGN.md, motion). */
export const COLLAPSE_MS = 220;
/**
 * Grace period before a hover peek closes, so a small mouse slip does not flicker. The page passes
 * the person's own setting (D-109); this is the hook's default.
 */
export const PEEK_LEAVE_MS = 250;
/**
 * Shrinking the window under a resting pointer makes AppKit report the pointer as entering again.
 * Enter events inside this window right after a shrink are that echo, not a real hover.
 */
export const SHRINK_ECHO_MS = 350;

/**
 * Applies the native window frame to the DOM and forces a style recalculation before returning,
 * so the next state change (the shape animating) starts from it as a real CSS transition. This
 * replaces waiting for two animation frames and removes about 30 ms of lag from every open.
 */
function commitNow(update: () => void) {
  flushSync(update);
  void document.documentElement.offsetWidth;
}

/** Size order of the states that rest on screen: a smaller one is reached by shrinking the window last. */
function size(state: NotchState): number {
  return state === 'collapsed' ? 0 : state === 'pill' ? 1 : 2;
}

export interface NotchOptions {
  /** Something needs the person: the closed notch rests as the pill (D-107) instead of the plain notch. */
  pill?: boolean;
  /** The screen is being recorded (D-214): the closed notch rests as the peek, with the time and Stop. */
  recording?: boolean;
  /** Wait from the pointer entering the closed notch to the peek opening (D-109). Default: none. */
  openDelayMs?: number;
  /** Wait from the pointer leaving the peek to the peek closing (D-109). Default: `PEEK_LEAVE_MS`. */
  closeDelayMs?: number;
  /** A question of macOS, or a window over the panel, has the keyboard: losing the focus does not close the panel. Default: false. */
  holdOpen?: boolean;
}

/** The two sizes of the island. */
export type IslandShape = 'island' | 'track';
export const isIsland = (state: NotchState): state is IslandShape =>
  state === 'island' || state === 'track';

export interface NotchController {
  layout: NotchLayout | null;
  /** What the user sees: the size the shape animates towards. */
  visual: NotchState;
  /**
   * Where the native window takes the pointer (D-108: the window itself never resizes). It leads
   * `visual` when growing and lags when shrinking.
   */
  windowState: NotchState;
  /** Milliseconds the last native resize took (spike measurement). */
  lastResizeMs: number | null;
  /** Milliseconds from the global shortcut to the first painted frame of the open panel. */
  shortcutMs: number | null;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  expand: () => void;
  collapse: () => void;
  /** Grows the island out of the notch (D-073), unless the panel is open. A new track has a larger one (D-143). */
  showIsland: (shape?: IslandShape) => void;
  /** Takes the island back into the notch, if it is showing. */
  hideIsland: () => void;
}

/**
 * State machine for the notch panel.
 * Growing: widen the window's pointer zone first, then animate the content into it.
 * Shrinking: animate the content out first, then shrink the pointer zone (D-108).
 */
type Rest = 'collapsed' | 'pill' | 'peek';

export function useNotch(api: NotchApi, options: NotchOptions = {}): NotchController {
  const rest: Rest =
    options.recording === true ? 'peek' : options.pill === true ? 'pill' : 'collapsed';
  // Read through refs, so a changed setting applies to the next hover without new callbacks.
  const openDelay = useRef(options.openDelayMs ?? 0);
  const closeDelay = useRef(options.closeDelayMs ?? PEEK_LEAVE_MS);
  useEffect(() => {
    openDelay.current = options.openDelayMs ?? 0;
    closeDelay.current = options.closeDelayMs ?? PEEK_LEAVE_MS;
  }, [options.openDelayMs, options.closeDelayMs]);
  const [layout, setLayout] = useState<NotchLayout | null>(null);
  const [visual, setVisual] = useState<NotchState>('collapsed');
  const [windowState, setWindowState] = useState<NotchState>('collapsed');
  const [lastResizeMs, setLastResizeMs] = useState<number | null>(null);
  const [shortcutMs, setShortcutMs] = useState<number | null>(null);
  /** Set when the global shortcut asked for the panel, until its first frame has been reported. */
  const openedByShortcut = useRef(false);
  const visualRef = useRef<NotchState>('collapsed');
  /** Where the notch rests when nothing is open: the plain notch, the pill, or the peek while it records. */
  const restRef = useRef<Rest>(rest);
  const token = useRef(0);
  const onPointerEnterRef = useRef<() => void>(() => {});
  const onPointerLeaveRef = useRef<() => void>(() => {});
  const lastShrinkAt = useRef(Number.NEGATIVE_INFINITY);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const enterTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void api.layout().then((value) => {
      if (active) setLayout(value);
    });
    return () => {
      active = false;
    };
  }, [api]);

  // The displays changed (plugged in or out, another resolution, the lid): take the new layout and
  // put the native window where it belongs in its current state.
  const windowStateRef = useRef<NotchState>('collapsed');
  useEffect(() => {
    windowStateRef.current = windowState;
  }, [windowState]);
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onLayoutChanged((value) => {
        if (!active) return;
        setLayout(value);
        void api.setState(windowStateRef.current);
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

  // Native hover tracking (works while the app is inactive, unlike WebView mouse events).
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onPointer((inside) => {
        if (inside) onPointerEnterRef.current();
        else onPointerLeaveRef.current();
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

  const show = useCallback((next: NotchState) => {
    visualRef.current = next;
    setVisual(next);
  }, []);

  const transitionTo = useCallback(
    async (next: NotchState) => {
      const id = ++token.current;
      // Going to a smaller resting size: the shape shrinks first and the window after it.
      if (size(next) < 2 && size(next) < size(visualRef.current)) {
        show(next);
        await new Promise((resolve) => setTimeout(resolve, COLLAPSE_MS));
        if (id !== token.current) return;
        await api.setState(next);
        lastShrinkAt.current = performance.now();
        if (id === token.current) setWindowState(next);
        return;
      }
      const started = performance.now();
      await api.setState(next);
      if (id !== token.current) return;
      setLastResizeMs(Math.round(performance.now() - started));
      // Grow the window first and commit it, so the change of `visual` below is a real transition
      // that grows from the notch, not a jump.
      commitNow(() => setWindowState(next));
      show(next);
    },
    [api, show],
  );

  /** Cancels a pending peek close and a pending peek open. */
  const clearLeaveTimer = () => {
    if (leaveTimer.current !== undefined) clearTimeout(leaveTimer.current);
    leaveTimer.current = undefined;
    if (enterTimer.current !== undefined) clearTimeout(enterTimer.current);
    enterTimer.current = undefined;
  };

  const onPointerEnter = useCallback(() => {
    clearLeaveTimer();
    // After a close (Esc, click away) the pointer may still rest on the notch: ignore the echo.
    if (performance.now() - lastShrinkAt.current < SHRINK_ECHO_MS) return;
    if (size(visualRef.current) >= 2) return;
    // Passing over the notch on the way to a menu bar item leaves before the wait is over.
    if (openDelay.current <= 0) {
      void transitionTo('peek');
      return;
    }
    enterTimer.current = setTimeout(() => {
      enterTimer.current = undefined;
      if (size(visualRef.current) < 2) void transitionTo('peek');
    }, openDelay.current);
  }, [transitionTo]);

  const onPointerLeave = useCallback(() => {
    clearLeaveTimer();
    if (visualRef.current === 'peek' && restRef.current !== 'peek') {
      leaveTimer.current = setTimeout(() => void transitionTo(restRef.current), closeDelay.current);
    }
  }, [transitionTo]);

  useEffect(() => {
    onPointerEnterRef.current = onPointerEnter;
    onPointerLeaveRef.current = onPointerLeave;
  }, [onPointerEnter, onPointerLeave]);

  const expand = useCallback(() => {
    clearLeaveTimer();
    if (visualRef.current !== 'expanded') void transitionTo('expanded');
  }, [transitionTo]);

  const collapse = useCallback(() => {
    clearLeaveTimer();
    if (visualRef.current !== restRef.current) void transitionTo(restRef.current);
  }, [transitionTo]);

  const showIsland = useCallback(
    (shape: IslandShape = 'island') => {
      clearLeaveTimer();
      if (visualRef.current !== 'expanded' && visualRef.current !== shape) {
        void transitionTo(shape);
      }
    },
    [transitionTo],
  );

  const hideIsland = useCallback(() => {
    if (isIsland(visualRef.current)) void transitionTo(restRef.current);
  }, [transitionTo]);

  // The pill comes and goes with what needs the person, while the notch is at rest; anything open keeps its
  // place and returns to the new rest when it closes.
  useEffect(() => {
    const before = restRef.current;
    restRef.current = rest;
    const now = visualRef.current;
    // A peek the pointer opened stays; one the notch only rested as does not.
    const rested = size(now) < 2 || (now === 'peek' && before === 'peek');
    if (rested && now !== rest) void transitionTo(rest);
  }, [rest, transitionTo]);

  // The global shortcut toggles the panel.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onToggle(() => {
        if (visualRef.current === 'expanded') {
          collapse();
        } else {
          openedByShortcut.current = true;
          expand();
        }
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [api, collapse, expand]);

  // A click on the Dock icon opens the panel and never closes it.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void api
      .onOpen(() => {
        if (visualRef.current !== 'expanded') expand();
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [api, expand]);

  // After the shortcut opened the panel, report the first painted frame to measure the latency.
  useEffect(() => {
    if (visual !== 'expanded' || !openedByShortcut.current) return;
    const frame = requestAnimationFrame(() => {
      openedByShortcut.current = false;
      void api.reportVisible().then((ms) => {
        if (ms !== null) setShortcutMs(ms);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [visual, api]);

  // The question is answered: the panel takes the keyboard back, so Esc and a click elsewhere close it again.
  const holdOpen = options.holdOpen === true;
  const holdRef = useRef(holdOpen);
  useEffect(() => {
    const held = holdRef.current;
    holdRef.current = holdOpen;
    if (held && !holdOpen && visualRef.current === 'expanded') void api.setState('expanded');
  }, [holdOpen, api]);

  // Esc and losing focus (click elsewhere) close the expanded panel.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) collapse();
    };
    const onBlur = () => {
      if (visualRef.current === 'expanded' && !holdRef.current) collapse();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
      clearLeaveTimer();
    };
  }, [collapse]);

  return {
    layout,
    visual,
    windowState,
    lastResizeMs,
    shortcutMs,
    onPointerEnter,
    onPointerLeave,
    expand,
    collapse,
    showIsland,
    hideIsland,
  };
}
