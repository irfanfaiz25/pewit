import type { Track } from '@/lib/ipc/music';

/** Where the track is at `now` (epoch ms): counted from its last report, kept inside the track. */
export function positionAt(track: Track, now: number): number {
  const passed = track.playing ? Math.max(0, now - track.atMs) * track.rate : 0;
  const at = Math.max(0, track.positionMs + passed);
  return track.durationMs === null ? at : Math.min(at, track.durationMs);
}

/** How much of the track has played, 0 to 1; null when its length is not known (a live stream). */
export function progressOf(track: Track, positionMs: number): number | null {
  if (!track.durationMs) return null;
  return Math.min(1, Math.max(0, positionMs / track.durationMs));
}

/** "3:07", or "1:02:09" from an hour on. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = String(total % 60).padStart(2, '0');
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** The radius of the tape on a reel that holds `share` of it: the tape's area is what shrinks and grows. */
export function reelRadius(hub: number, full: number, share: number): number {
  return Math.sqrt(hub * hub + Math.min(1, Math.max(0, share)) * (full * full - hub * hub));
}

/** One tick stands for this much of the track in every look (D-148). */
export const TICK_MS = 2000;

/** How many ticks a track has: one for every two seconds, but never more than there is room for. */
export function trackTicks(durationMs: number | null, most: number): number {
  const room = Math.max(1, Math.floor(most));
  return durationMs ? Math.min(room, Math.max(1, Math.round(durationMs / TICK_MS))) : room;
}

/** The ticks of a sound wave from index `from` up to (not including) `to`, 1 unit apart around `y` = 0. */
export function waveTicks(from: number, to: number, height: number, phase: number): string {
  let path = '';
  for (let index = from; index < to; index += 1) {
    const half = height * (0.35 + 0.65 * Math.abs(Math.sin(index * 0.42 + phase)));
    path += `M${index + 0.5} ${(-half).toFixed(2)}V${half.toFixed(2)}`;
  }
  return path;
}
