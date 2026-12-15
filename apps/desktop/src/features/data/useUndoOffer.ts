import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UNDO_MS } from './undo';

/** The "deleted, undo?" offer: holds the deleted item for a few seconds, then lets it go. */
export function useUndoOffer<T>() {
  const [offered, setOffered] = useState<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const offer = useCallback((item: T) => {
    setOffered(item);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOffered(null), UNDO_MS);
  }, []);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setOffered(null);
  }, []);

  return useMemo(() => ({ offered, offer, clear }), [offered, offer, clear]);
}
