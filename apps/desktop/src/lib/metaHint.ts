import { useEffect } from 'react';

/**
 * While Cmd is held, `<html data-meta>` is set, so links in plain text (todo titles, notes) can show
 * they open on Cmd+click without looking like links the rest of the time. One set of listeners is
 * shared by every component that asks for it, and removed when the last one unmounts.
 */
let users = 0;

function sync(event: KeyboardEvent | MouseEvent) {
  document.documentElement.toggleAttribute('data-meta', event.metaKey);
}

function clear() {
  document.documentElement.removeAttribute('data-meta');
}

export function useMetaHint(): void {
  useEffect(() => {
    if (users === 0) {
      window.addEventListener('keydown', sync, true);
      window.addEventListener('keyup', sync, true);
      // The key may be let go in another app; a pointer move or losing focus settles it.
      window.addEventListener('mousemove', sync, { capture: true, passive: true });
      window.addEventListener('blur', clear);
    }
    users += 1;
    return () => {
      users -= 1;
      if (users > 0) return;
      window.removeEventListener('keydown', sync, true);
      window.removeEventListener('keyup', sync, true);
      window.removeEventListener('mousemove', sync, true);
      window.removeEventListener('blur', clear);
      clear();
    };
  }, []);
}
