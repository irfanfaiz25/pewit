import { useEffect, useRef, type RefObject } from 'react';
import type { DockBox, NotchApi } from '@/lib/ipc/notch';

/** How long a shorter body keeps its old pointer zone, so the shape can shrink into the new one first (D-108). */
export const SHRINK_WAIT_MS = 260;

/** Where the open panel's body ends and how far its dock is lifted, both of which follow the tab (D-115). */
export interface DockFit {
  /** Points the dock is moved up, by a transform that layout offsets do not show. */
  lift: number;
  /** Height of the body; `null` is the full height. */
  body: number | null;
}

const FULL: DockFit = { lift: 0, body: null };

/**
 * While the panel is open, tells the native side where its dock is and how high its body is, so the
 * transparent space beside the dock and under a shorter body lets clicks through to the apps under
 * it (D-110, D-115). It reports again when the dock changes size (the chosen tab shows its name) or
 * the panel's height changes, and says `null` when the panel closes. A growing zone is reported at
 * once, a shrinking one after the shape has shrunk into it.
 *
 * `holder` is the positioned box the dock sits in. The box is read from layout (`offset*`), which
 * the reveal animation's transform does not move, so it is right while the dock is still arriving;
 * `fit.lift` is the one transform that is taken into account by hand.
 */
export function useDockZone(
  api: Pick<NotchApi, 'setDock'>,
  open: boolean,
  holder: RefObject<HTMLElement | null>,
  dock: RefObject<HTMLElement | null>,
  fit: DockFit = FULL,
): void {
  const latest = useRef(fit);
  const report = useRef<() => void>(() => {});
  const sent = useRef<number | null>(null);

  useEffect(() => {
    latest.current = fit;
  });

  useEffect(() => {
    const parent = holder.current;
    const node = dock.current;
    if (!open || !parent || !node) return;
    let last = '';
    sent.current = null;
    const run = () => {
      const { lift, body } = latest.current;
      const box: DockBox = {
        x: parent.offsetLeft + node.offsetLeft,
        y: parent.offsetTop + node.offsetTop - lift,
        width: node.offsetWidth,
        height: node.offsetHeight,
      };
      // Nothing to say before layout, or when nothing moved.
      const key = `${box.x},${box.y},${box.width},${box.height},${body ?? ''}`;
      if (box.width <= 0 || box.height <= 0 || key === last) return;
      last = key;
      sent.current = body;
      void api.setDock(box, body).catch(() => {});
    };
    report.current = run;
    run();
    const watcher = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(run);
    watcher?.observe(node);
    return () => {
      watcher?.disconnect();
      report.current = () => {};
      void api.setDock(null).catch(() => {});
    };
  }, [api, open, holder, dock]);

  const { lift, body } = fit;
  useEffect(() => {
    if (!open) return;
    // `null` is the full height, the tallest there is.
    const shrinking = (body ?? Infinity) < (sent.current ?? Infinity);
    if (!shrinking) {
      report.current();
      return;
    }
    const timer = setTimeout(() => report.current(), SHRINK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [open, lift, body]);
}
