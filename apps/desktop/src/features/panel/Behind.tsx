import { useEffect, useRef, type ReactNode } from 'react';

interface BehindProps {
  /** Something stands in its place for a while. */
  hidden: boolean;
  /** What was opened from it: its row gets the focus afterwards. */
  opened: string | null;
  children: ReactNode;
}

/**
 * What a panel shows while a todo is open in its place (D-198). It stays as it is, only out of sight: the list, a search, a
 * selection. When it is back it is at the same height, and the row the person came from has the focus.
 */
export function Behind({ hidden, opened, children }: BehindProps) {
  const box = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<Element, number>());
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (hidden) {
      last.current = opened;
      return;
    }
    const id = last.current;
    if (id === null) return;
    last.current = null;
    // A list that is not shown forgets how far it was scrolled.
    for (const [node, top] of heights.current) if (node.isConnected) node.scrollTop = top;
    // Unless something else has the focus by now (a search that was opened).
    if (document.activeElement && document.activeElement !== document.body) return;
    const name = CSS.escape(id);
    box.current
      ?.querySelector<HTMLElement>(`[data-todo-title="${name}"], [data-open-todo="${name}"]`)
      ?.focus({ preventScroll: true });
  }, [hidden, opened]);

  return (
    <div
      ref={box}
      className={hidden ? 'hidden' : 'contents'}
      onScrollCapture={(event) => {
        // Going out of sight scrolls to the top, which is not what the person did.
        if (hidden || !(event.target instanceof Element)) return;
        heights.current.set(event.target, event.target.scrollTop);
      }}
    >
      {children}
    </div>
  );
}
