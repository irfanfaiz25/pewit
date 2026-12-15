import { createContext, useContext, useLayoutEffect, useState } from 'react';

/** How much room a panel has: `wide` shows everything, the others fold things away. */
export type PanelSize = 'wide' | 'medium' | 'narrow';

/** The panel width, in pixels, from which it is `wide`, and from which it is `medium`. */
export const WIDE_FROM = 460;
export const MEDIUM_FROM = 340;

/** The size class of a width. A width that is not known yet (0) is treated as wide. */
export function sizeFor(width: number): PanelSize {
  if (width <= 0 || width >= WIDE_FROM) return 'wide';
  return width >= MEDIUM_FROM ? 'medium' : 'narrow';
}

/** What the components inside a panel read to decide how much to show. The notch is always `wide`. */
export const PanelSizeContext = createContext<PanelSize>('wide');

export function usePanelSize(): PanelSize {
  return useContext(PanelSizeContext);
}

/**
 * Follows the width of an element, and says which size class it is in. The element comes from a
 * callback ref kept in state, so it is found even when it only appears later.
 */
export function useMeasuredPanelSize(element: HTMLElement | null): PanelSize {
  const [size, setSize] = useState<PanelSize>('wide');

  useLayoutEffect(() => {
    if (!element) return;
    const update = (width: number) =>
      setSize((current) => {
        const next = sizeFor(width);
        return next === current ? current : next;
      });
    update(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return size;
}
