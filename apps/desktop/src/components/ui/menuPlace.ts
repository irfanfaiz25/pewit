import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

/** Room kept between the menu and the window's edges, and between the menu and its button. */
const EDGE = 8;
const GAP = 4;
/** The tallest a menu grows before it scrolls. */
const MAX_HEIGHT = 320;

/**
 * Where the menu goes, in window coordinates: under the button, or above it when there is more
 * room there and not enough below; lined up with the button's chosen edge and kept on screen.
 */
export function menuPlacement(
  button: { top: number; bottom: number; left: number; right: number },
  menu: { width: number; height: number },
  window: { width: number; height: number },
  align: 'start' | 'end',
): CSSProperties {
  const below = window.height - button.bottom - GAP - EDGE;
  const above = button.top - GAP - EDGE;
  const up = menu.height > below && above > below;
  const wanted = align === 'end' ? button.right - menu.width : button.left;
  const left = Math.max(EDGE, Math.min(wanted, window.width - menu.width - EDGE));
  const maxHeight = Math.max(0, Math.min(MAX_HEIGHT, up ? above : below));
  return up
    ? { left, bottom: window.height - button.top + GAP, maxHeight }
    : { left, top: button.bottom + GAP, maxHeight };
}

interface MenuPlaceOptions {
  open: boolean;
  /** The button, or a box around nothing but it. */
  button: RefObject<HTMLElement | null>;
  menu: RefObject<HTMLElement | null>;
  align: 'start' | 'end';
  /** Changes when the menu has another size. */
  size?: unknown;
}

/**
 * The place of an open menu that is drawn at the top of the page (a portal), so no panel cuts it off. Null until it is
 * measured; measured before it is painted, and again when the window or a list around the button moves.
 */
export function useMenuPlace({
  open,
  button,
  menu,
  align,
  size,
}: MenuPlaceOptions): CSSProperties | null {
  const [place, setPlace] = useState<CSSProperties | null>(null);
  if (!open && place) setPlace(null);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const box = button.current?.getBoundingClientRect();
      const node = menu.current;
      if (!box || !node) return;
      setPlace(
        menuPlacement(
          box,
          { width: node.offsetWidth, height: node.scrollHeight },
          { width: window.innerWidth, height: window.innerHeight },
          align,
        ),
      );
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, button, menu, align, size]);
  return open ? place : null;
}
