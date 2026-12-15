import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** Whether the person asked the system for less motion (Reduce Motion). */
export function prefersReducedMotion(): boolean {
  return window.matchMedia?.(QUERY).matches ?? false;
}

function subscribe(callback: () => void): () => void {
  const list = window.matchMedia?.(QUERY);
  list?.addEventListener?.('change', callback);
  return () => list?.removeEventListener?.('change', callback);
}

/** `prefersReducedMotion`, kept up to date while the page is open. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
