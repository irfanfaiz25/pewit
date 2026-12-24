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

/** A sine wave along `y`, drawn with one curve per half period. */
export function wavePath(width: number, period: number, y: number, height: number): string {
  const half = period / 2;
  let path = `M0 ${y}`;
  for (let i = 0; i * half < width; i += 1) {
    const x = i * half;
    // A quadratic curve reaches half of its control point.
    path += `Q${x + half / 2} ${y + (i % 2 ? height : -height) * 2} ${x + half} ${y}`;
  }
  return path;
}

/** The black shape a line follows: its size and its round corners, in px. */
export interface Shape {
  width: number;
  height: number;
  /** The round corners at the bottom, and at the top (a floating island has those; a notch does not). */
  radius: number;
  topRadius: number;
  /** How far from the top the sides start: above that a notch curves outwards into the menu bar. */
  ear: number;
}

/**
 * The line of light inside the island's edge, `inset` px from it everywhere: down the left side, along the bottom, up
 * the right side. The corners are arcs around the same centres as the shape's own, so the gap never changes.
 */
export function edgePath({ width, height, radius, topRadius, ear }: Shape, inset: number): string {
  const right = width - inset;
  const bottom = height - inset;
  const arc = (r: number, x: number, y: number) => `A${r - inset} ${r - inset} 0 0 0 ${x} ${y}`;
  const start = topRadius
    ? `M${topRadius} ${inset}${arc(topRadius, inset, topRadius)}`
    : `M${inset} ${ear}`;
  const end = topRadius ? `V${topRadius}${arc(topRadius, width - topRadius, inset)}` : `V${ear}`;
  return (
    `${start}V${height - radius}${arc(radius, radius, bottom)}` +
    `H${width - radius}${arc(radius, right, height - radius)}${end}`
  );
}
