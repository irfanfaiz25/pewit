import { useEffect, useState } from 'react';

/** The least height of the open panel's body (D-115). Rust keeps the same floor for its pointer zone. */
export const MIN_BODY = 120;

/** The body's height for content of `natural` height under a header of `chrome`, kept between the floor and `max`. */
export function fitBody(natural: number, chrome: number, max: number): number {
  if (!Number.isFinite(natural) || natural <= 0) return max;
  return Math.min(max, Math.max(Math.min(MIN_BODY, max), Math.round(chrome + natural)));
}

/**
 * The open panel's height follows the tab (D-115). Tabs that hold a list that grows and scrolls (todos,
 * notes, docs, check-in) keep the full height, so the panel does not jump as items come and go.
 * Home, whose content is a short, finite list, is as high as its content.
 *
 * `fit` says the content column (`measure`, a callback ref) is at its natural height, so its size can be
 * read. Until it has been read, the panel has its full height.
 */
export function usePanelHeight(
  fit: boolean,
  chrome: number,
  max: number,
): [measure: (node: HTMLDivElement | null) => void, body: number] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [natural, setNatural] = useState(0);

  useEffect(() => {
    if (!fit || !node) return;
    const read = () => setNatural(node.offsetHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [fit, node]);

  return [setNode, fit ? fitBody(natural, chrome, max) : max];
}
