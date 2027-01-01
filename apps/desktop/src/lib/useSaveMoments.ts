import { useEffect } from 'react';

/**
 * Calls `save` at the moments after which the page may not get another one: the window loses the keyboard (the panel folds,
 * another app comes to the front), and ⌘ goes down, which comes just before the Q of ⌘Q. That ends the app without asking
 * the page.
 */
export function useSaveMoments(save: () => unknown): void {
  useEffect(() => {
    const onBlur = () => void save();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Meta') void save();
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [save]);
}
