import { useSyncExternalStore, type CSSProperties } from 'react';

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

/**
 * The island's motion numbers that script needs (the rest live in `styles/tokens.css`). They must
 * match the tokens `--motion-content-delay` and `--motion-stagger`; a test checks it.
 */
export const MOTION = {
  /** How long content waits after the shape starts moving. */
  contentDelayMs: 110,
  /** The gap between one item and the next as they come in. */
  staggerMs: 30,
} as const;

/** The delay of the item at `index` in a staggered reveal. */
export function revealDelayMs(index = 0): number {
  return MOTION.contentDelayMs + index * MOTION.staggerMs;
}

/**
 * The `transition` of content that fades in, rises and loses a little blur (`show`), or leaves at
 * once (not `show`). `delayMs` is when it starts, as from `revealDelayMs`.
 */
export function revealTransition(show: boolean, delayMs = revealDelayMs()): string {
  return show
    ? `opacity var(--motion-reveal-fade) ${delayMs}ms, transform var(--motion-reveal-move) ${delayMs}ms, filter var(--motion-reveal-blur) ${delayMs}ms`
    : 'opacity var(--motion-leave), transform var(--motion-leave), filter var(--motion-leave)';
}

/** `revealTransition` with the hidden and shown looks, for content that comes from `from`. */
export function revealStyle(
  show: boolean,
  hidden: { transform: string; filter?: string },
  delayMs?: number,
): CSSProperties {
  return {
    opacity: show ? 1 : 0,
    transform: show ? 'none' : hidden.transform,
    filter: show ? 'none' : (hidden.filter ?? 'blur(6px)'),
    transition: revealTransition(show, delayMs),
  };
}
