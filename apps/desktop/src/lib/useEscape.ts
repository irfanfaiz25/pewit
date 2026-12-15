import { useEffect, type RefObject } from 'react';

/**
 * Calls `onEscape` when Escape is pressed anywhere inside the element, and keeps the key from
 * reaching the panel behind it (which would close the whole panel). A listener is used instead of
 * a handler prop because the container is not itself interactive.
 */
export function useEscape(
  ref: RefObject<HTMLElement | null>,
  onEscape: () => void,
  enabled = true,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onEscape();
    };
    element.addEventListener('keydown', onKeyDown);
    return () => element.removeEventListener('keydown', onKeyDown);
  }, [ref, onEscape, enabled]);
}
