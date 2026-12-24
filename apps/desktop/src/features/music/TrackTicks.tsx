import { litCount } from '@/components/ui/ticks/geometry';
import { Seek } from './parts';
import { trackTicks, waveTicks } from './progress';
import type { Scene } from './scene';

/** The most ticks a row has: any more would touch each other in the narrowest one. */
const MOST = 110;

/**
 * The track as a row of ticks, as wide as its box, with the slider over it. With `wave` the ticks that have played
 * are as high as a sound wave that moves on every second.
 */
export function TrackTicks({
  scene,
  height,
  wave = false,
}: {
  scene: Scene;
  height: number;
  wave?: boolean;
}) {
  const { progress, positionMs } = scene.playhead;
  const count = trackTicks(scene.track.durationMs, MOST);
  const lit = litCount(count, progress ?? 0);
  const most = height / 2 - 1;
  const rest = wave ? Math.min(2, most * 0.4) : most;
  const phase = scene.track.playing && !scene.still ? Math.floor(positionMs / 1000) * 0.9 : 0;
  const flat = (from: number, to: number, half: number) =>
    Array.from({ length: Math.max(0, to - from) }, (_, i) => `M${from + i + 0.5} ${-half}V${half}`);
  return (
    <div
      className="relative"
      style={{ height }}
      data-testid="track-ticks"
      data-progress={progress ?? undefined}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 ${-height / 2} ${count} ${height}`}
        preserveAspectRatio="none"
        className="ticks ticks-row block h-full w-full"
      >
        <path className="tick-rest" d={flat(lit, count, rest).join('')} />
        <path
          className="tick-lit"
          d={wave ? waveTicks(0, lit, most, phase) : flat(0, lit, most).join('')}
        />
      </svg>
      <Seek scene={scene} style={{ inset: '-6px 0' }} />
    </div>
  );
}
