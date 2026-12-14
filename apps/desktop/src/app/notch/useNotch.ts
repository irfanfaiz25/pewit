import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { NotchApi, NotchLayout, NotchState } from '@/lib/ipc/notch';

/** Time the shape needs to shrink before the native window is resized (see DESIGN.md, motion). */
export const COLLAPSE_MS = 260;
/** Grace period before a hover peek closes, so a small mouse slip does not flicker. */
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

export interface NotchController {
  layout: NotchLayout | null;
  /** What the user sees: the size the shape animates towards. */
  visual: NotchState;
  /** The frame the native window currently has. It leads `visual` when growing and lags when shrinking. */
  windowState: NotchState;
  /** Milliseconds the last native resize took (spike measurement). */
  lastResizeMs: number | null;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  expand: () => void;
  collapse: () => void;
}

/**
 * State machine for the notch panel.
 * Growing: resize the native window first, then animate the content into it.
 * Shrinking: animate the content out first, then shrink the native window.
 */
export function useNotch(api: NotchApi): NotchController {
  const [layout, setLayout] = useState<NotchLayout | null>(null);
  const [visual, setVisual] = useState<NotchState>('collapsed');
  const [windowState, setWindowState] = useState<NotchState>('collapsed');
  const [lastResizeMs, setLastResizeMs] = useState<number | null>(null);
  const visualRef = useRef<NotchState>('collapsed');
  const token = useRef(0);
  const onPointerEnterRef = useRef<() => void>(() => {});
  const onPointerLeaveRef = useRef<() => void>(() => {});
  const lastShrinkAt = useRef(Number.NEGATIVE_INFINITY);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void api.layout().then((value) => {
      if (active) setLayout(value);
    });
    return () => {
      active = false;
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
      if (next === 'collapsed') {
        show('collapsed');
        await new Promise((resolve) => setTimeout(resolve, COLLAPSE_MS));
        if (id !== token.current) return;
        await api.setState('collapsed');
        lastShrinkAt.current = performance.now();
        if (id === token.current) setWindowState('collapsed');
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

  const clearLeaveTimer = () => {
    if (leaveTimer.current !== undefined) clearTimeout(leaveTimer.current);
    leaveTimer.current = undefined;
  };

  const onPointerEnter = useCallback(() => {
    clearLeaveTimer();
    // After a close (Esc, click away) the pointer may still rest on the notch: ignore the echo.
    if (performance.now() - lastShrinkAt.current < SHRINK_ECHO_MS) return;
    if (visualRef.current === 'collapsed') void transitionTo('peek');
  }, [transitionTo]);

  const onPointerLeave = useCallback(() => {
    clearLeaveTimer();
    if (visualRef.current === 'peek') {
      leaveTimer.current = setTimeout(() => void transitionTo('collapsed'), PEEK_LEAVE_MS);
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
    if (visualRef.current !== 'collapsed') void transitionTo('collapsed');
  }, [transitionTo]);

  // Esc and losing focus (click elsewhere) close the expanded panel.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') collapse();
    };
    const onBlur = () => {
      if (visualRef.current === 'expanded') collapse();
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
    onPointerEnter,
    onPointerLeave,
    expand,
    collapse,
  };
}
