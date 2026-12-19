import { useEffect, type RefObject } from 'react';
import type { DockBox, NotchApi } from '@/lib/ipc/notch';

/**
 * While the panel is open, tells the native side where its dock is, so the transparent space
 * beside the dock lets clicks through to the apps under it (D-110). It reports again when the
 * dock changes size (the chosen tab shows its name) and says `null` when the panel closes.
 *
 * `holder` is the positioned box the dock sits in. The box is read from layout (`offset*`), which
 * the reveal animation's transform does not move, so it is right while the dock is still arriving.
 */
export function useDockZone(
  api: Pick<NotchApi, 'setDock'>,
  open: boolean,
  holder: RefObject<HTMLElement | null>,
  dock: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const parent = holder.current;
    const node = dock.current;
    if (!open || !parent || !node) return;
    let last = '';
    const report = () => {
      const box: DockBox = {
        x: parent.offsetLeft + node.offsetLeft,
        y: parent.offsetTop + node.offsetTop,
        width: node.offsetWidth,
        height: node.offsetHeight,
      };
      // Nothing to say before layout, or when nothing moved.
      const key = `${box.x},${box.y},${box.width},${box.height}`;
      if (box.width <= 0 || box.height <= 0 || key === last) return;
      last = key;
      void api.setDock(box).catch(() => {});
    };
    report();
    const watcher = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(report);
    watcher?.observe(node);
    return () => {
      watcher?.disconnect();
      void api.setDock(null).catch(() => {});
    };
  }, [api, open, holder, dock]);
}
