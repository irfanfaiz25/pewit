import type { LimitWindow } from '@/lib/ipc/usage';

/**
 * How the use of a limit runs against the clock (D-148): how much of the window's time has gone by, and how much would
 * be used at the reset if it goes on like this. Pure rules, only for limits a tool reported itself.
 */

export const FIVE_HOUR_MINUTES = 300;
export const SEVEN_DAY_MINUTES = 7 * 24 * 60;
const MINUTE = 60_000;

/** How much of a window of `minutes` that ends at `resetsAt` has gone by, 0 to 1; null when that cannot be said. */
export function clockShare(resetsAt: number, minutes: number, now: number): number | null {
  const length = minutes * MINUTE;
  const left = resetsAt - now;
  if (!(length > 0) || !Number.isFinite(left) || left <= 0 || left > length) return null;
  return 1 - left / length;
}

/** With less of the window gone than this, one busy minute would look like a whole week of it. */
const TOO_EARLY = 0.1;

/**
 * The percentage at the reset if the use goes on at the same pace. Null while it is too early to say, when nothing was
 * used, or when the limit is already reached.
 */
export function projectedPercent(
  window: LimitWindow,
  defaultMinutes: number,
  now: number,
): number | null {
  const gone = clockShare(window.resetsAt, window.windowMinutes ?? defaultMinutes, now);
  if (gone === null || gone < TOO_EARLY) return null;
  if (window.usedPercent <= 0 || window.usedPercent >= 100) return null;
  return Math.max(Math.round(window.usedPercent), Math.round(window.usedPercent / gone));
}
