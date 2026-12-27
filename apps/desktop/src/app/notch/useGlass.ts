import { useEffect, useState } from 'react';
import type { GlassMotion, GlassShape, NotchGlassApi } from '@/lib/ipc/notchGlass';

/** How long the glass stays after the panel left its open state: the longest move, and the wait before it. */
export const GLASS_HOLD_MS = 420;
/** The page starts a shrinking move at the latest this long after it asked the native side to start. */
export const GLASS_WAIT_MS = 60;

const same = (a: GlassShape, b: GlassShape) =>
  a.width === b.width &&
  a.height === b.height &&
  a.radius === b.radius &&
  a.topRadius === b.topRadius;

interface GlassOptions {
  /** The panel is open. */
  open: boolean;
  /** The shape the panel should have now. */
  target: GlassShape;
  motion: GlassMotion;
}

/**
 * Keeps the native glass inside the shape the page draws (D-167). The two sides move on the same curve but on
 * different clocks, so the smaller shape must win: a growing page starts at once, a shrinking one a frame after the
 * native side said it has started. Returns the shape to draw, and whether the ground is glass now.
 */
export function useGlass(
  api: NotchGlassApi,
  { open, target, motion }: GlassOptions,
): { shape: GlassShape; glass: boolean } {
  const [on, setOn] = useState(false);
  const [glass, setGlass] = useState(false);
  const [shape, setShape] = useState(target);

  useEffect(() => {
    let gone = false;
    /** A change was heard: the first answer may be older. */
    let heard = false;
    let off: (() => void) | undefined;
    // A page that was loaded again starts closed.
    void api.shape(null, 'none').catch(() => {});
    void api
      .get()
      .then((value) => {
        if (!gone && !heard) setOn(value === true);
      })
      .catch(() => {});
    void api
      .onChanged((value) => {
        heard = true;
        setOn(value === true);
      })
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);

  // Lit while the panel is open, and until the shape has folded away.
  if (glass && !on) setGlass(false);
  if (!glass && on && open) setGlass(true);

  const shrinks = target.width < shape.width || target.height < shape.height;
  const waits = glass && on && shrinks;
  if (!waits && !same(shape, target)) setShape(target);

  const { width, height, radius, topRadius } = target;
  useEffect(() => {
    if (!glass) return;
    const to = { width, height, radius, topRadius };
    const asked = api.shape(to, motion).catch(() => {});
    if (!waits) return;
    let frame = 0;
    let done = false;
    const start = () => {
      if (done) return;
      done = true;
      frame = requestAnimationFrame(() => setShape(to));
    };
    const late = setTimeout(start, GLASS_WAIT_MS);
    void asked.then(start);
    return () => {
      done = true;
      clearTimeout(late);
      cancelAnimationFrame(frame);
    };
    // `waits` belongs to the target that set it: the shape arriving at it is not a new move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, glass, width, height, radius, topRadius, motion]);

  useEffect(() => {
    if (!glass || open) return;
    const timer = setTimeout(() => {
      setGlass(false);
      void api.shape(null, 'none').catch(() => {});
    }, GLASS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [api, glass, open]);

  return { shape: waits ? shape : target, glass: glass && on };
}
