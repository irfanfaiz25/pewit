import { useEffect, useRef } from 'react';

/**
 * Esc for the views that take over a panel for a while (search, an open editor, a selection).
 *
 * The panels hide or fold on Esc with a listener on `window`. A view that is open must get the key
 * first, wherever the focus is: on its own field, or on nothing at all after a click on empty
 * space. So the open views form a stack, and one `document` listener (which runs before the
 * `window` one) gives Esc to the newest and stops it there. A control that handles Esc itself (a
 * menu, an input that cancels) stops the key before it reaches `document`, and so still wins.
 */
const layers: { current: () => void }[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const top = layers[layers.length - 1];
  if (!top) return;
  event.preventDefault();
  event.stopPropagation();
  top.current();
}

/** While `enabled`, Esc calls `onEscape` instead of reaching the panel (newest layer first). */
export function useEscapeLayer(onEscape: () => void, enabled = true): void {
  // The latest callback, so a re-render does not move the layer in the stack.
  const handler = useRef(onEscape);
  useEffect(() => {
    handler.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!enabled) return;
    const layer = { current: () => handler.current() };
    layers.push(layer);
    if (layers.length === 1) document.addEventListener('keydown', onKeyDown);
    return () => {
      const at = layers.indexOf(layer);
      if (at >= 0) layers.splice(at, 1);
      if (layers.length === 0) document.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);
}
