import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

/**
 * What is drawn over a window for a moment: menus, pickers, the bars of the editor. The notch lets clicks through under a
 * short panel, so it has to know how far down something of its own hangs (D-181, KI-063). Everything that is drawn outside
 * the panel says so here; the place is one per window.
 */
const reaches = new Map<symbol, number>();
const listeners = new Set<() => void>();
let lowest = 0;

function changed() {
  const now = Math.max(0, ...reaches.values());
  if (now === lowest) return;
  lowest = now;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Says that something is open. A menu takes the whole window: a click beside it closes the menu and does nothing else. With
 * `bar`, the element of a bar that stays while the person works, only down to its lower edge: a click elsewhere is one.
 */
export function useOverlay(open: boolean, bar?: RefObject<HTMLElement | null>): void {
  const id = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const mine = (id.current ??= Symbol('overlay'));
    const reach = bar ? (bar.current?.getBoundingClientRect().bottom ?? 0) : Infinity;
    if (reaches.get(mine) === reach) return;
    reaches.set(mine, reach);
    changed();
    // A bar moves with the text, so it is measured again after each render of its own.
  });
  useEffect(() => {
    if (!open) return;
    return () => {
      if (id.current) reaches.delete(id.current);
      changed();
    };
  }, [open]);
}

/** How far down the window something is open, in px: 0 for nothing, `Infinity` for a menu. */
export function useOverlayReach(): number {
  return useSyncExternalStore(subscribe, () => lowest);
}
