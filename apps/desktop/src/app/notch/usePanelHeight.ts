import { useEffect, useState } from 'react';

/** The least height of the open panel's body (D-115). Rust keeps the same floor for its pointer zone. */
export const MIN_BODY = 120;

/**
 * The least height of a tab that holds a list (todos, notes, docs, search). A short list keeps this much, so
 * the panel does not jump with every item that comes or goes.
 */
export const LIST_BODY = 360;

/** The body's height for content of `natural` height under a header of `chrome`, kept between the floor and `max`. */
export function fitBody(natural: number, chrome: number, max: number): number {
  if (!Number.isFinite(natural) || natural <= 0) return max;
  return Math.min(max, Math.max(Math.min(MIN_BODY, max), Math.round(chrome + natural)));
}

/**
 * The open panel is as high as its content (D-115, D-148). `measure` is a callback ref for the content
 * column, which is laid out at its natural height with its own least and most height; a list longer than that
 * scrolls inside it. Until the column has been read, the panel has its full height.
 */
export function usePanelHeight(
  chrome: number,
  max: number,
): [measure: (node: HTMLDivElement | null) => void, body: number] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [natural, setNatural] = useState(0);

  useEffect(() => {
    if (!node) return;
    const read = () => setNatural(node.offsetHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [node]);

  return [setNode, fitBody(natural, chrome, max)];
}
