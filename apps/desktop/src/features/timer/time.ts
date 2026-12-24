import type { Timer } from '@/lib/ipc/timer';

/** Time run so far: never negative (the clock may be set back), never past the end. */
export function elapsedMs(timer: Timer, now: number): number {
  const stretch = timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince);
  const total = timer.bankedMs + stretch;
  return timer.durationMs === null ? total : Math.min(total, timer.durationMs);
}

/** What a timer shows: the time left of a countdown, the time run of a stopwatch. */
export function shownMs(timer: Timer, now: number): number {
  const elapsed = elapsedMs(timer, now);
  return timer.durationMs === null ? elapsed : timer.durationMs - elapsed;
}

/** How much of the dial is lit: the time left of a countdown, or the seconds of a stopwatch's minute; all when it ended. */
export function dialShare(timer: Timer, now: number): number {
  if (timer.ended) return 1;
  const ms = shownMs(timer, now);
  if (timer.durationMs === null) return (Math.floor(ms / 1000) % 60) / 60;
  return timer.durationMs > 0 ? ms / timer.durationMs : 0;
}

/** When a running countdown reaches its end (ms); null for a stopwatch, a paused or an ended timer. */
export function endsAt(timer: Timer): number | null {
  if (timer.runningSince === null || timer.durationMs === null || timer.ended) return null;
  return timer.runningSince + Math.max(0, timer.durationMs - timer.bankedMs);
}

/** `4:05`, or `1:02:09` from an hour on. A time left counts a started second as a whole one. */
export function clockText(timer: Timer, now: number): string {
  const ms = shownMs(timer, now);
  const total = timer.durationMs === null ? Math.floor(ms / 1000) : Math.ceil(ms / 1000);
  const seconds = String(total % 60).padStart(2, '0');
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * The short label of the closed pill: whole minutes, and seconds only in the last minute of a
 * countdown, so a running timer repaints once a minute (D-135, D-138).
 */
export function pillText(timer: Timer, now: number): string {
  const ms = shownMs(timer, now);
  if (timer.durationMs === null) return `${Math.floor(ms / 60_000)}m`;
  return ms > 60_000 ? `${Math.ceil(ms / 60_000)}m` : `${Math.ceil(ms / 1000)}s`;
}

/** How long until `pillText` can change; null when it cannot (paused or ended). */
export function pillChangesIn(timer: Timer, now: number): number | null {
  if (timer.runningSince === null) return null;
  const ms = shownMs(timer, now);
  if (timer.durationMs === null) return 60_000 - (ms % 60_000);
  if (ms <= 0) return null;
  const step = ms > 60_000 ? 60_000 : 1_000;
  return ((ms - 1) % step) + 1;
}

/** How long until `clockText` changes; null when it cannot. */
export function clockChangesIn(timer: Timer, now: number): number | null {
  if (timer.runningSince === null) return null;
  const ms = shownMs(timer, now);
  if (timer.durationMs === null) return 1000 - (ms % 1000);
  return ms <= 0 ? null : ((ms - 1) % 1000) + 1;
}
