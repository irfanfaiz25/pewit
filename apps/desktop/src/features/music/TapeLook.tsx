import { DIAL, ringPath } from '@/components/ui/ticks/geometry';
import { Album, Controls, MESSAGE_GLIDE_MS, Seek, Times, Words } from './parts';
import { clock, reelRadius } from './progress';
import type { Look, Scene } from './scene';
import { useScrub } from './useScrub';

const TEETH = [0, 60, 120, 180, 240, 300];
/** The ticks around a hub, in the units of a dial that is as wide as the hub. */
const HUB_TICKS = { count: 30, inner: 78, outer: 96 };
const HUB_PATH = ringPath(HUB_TICKS);

/**
 * One reel, `full` px in radius when it holds all the tape. The left one carries the album in its hub and empties as
 * the track plays; the right one fills. A track of unknown length has half on each.
 */
function Reel({ scene, side, full }: { scene: Scene; side: 'left' | 'right'; full: number }) {
  const hub = full * (side === 'left' ? 0.62 : 0.36);
  const played = scene.playhead.progress ?? 0.5;
  // Rounded: a tenth of a px is not seen, and the reel is not drawn again for it.
  const radius =
    Math.round(reelRadius(hub, full - 1, side === 'left' ? 1 - played : played) * 10) / 10;
  const size = full * 2;
  return (
    <span
      aria-hidden="true"
      className="music-reel"
      style={{ width: size, height: size }}
      data-testid={`reel-${side}`}
      data-radius={radius}
    >
      <svg viewBox={`0 0 ${size} ${size}`}>
        <circle cx={full} cy={full} r={radius} className="music-reel-tape" />
        <circle cx={full} cy={full} r={hub + (radius - hub) * 0.6} className="music-reel-groove" />
        <circle cx={full} cy={full} r={hub} className="music-reel-hub" />
      </svg>
      <span className="music-reel-turn" style={{ inset: full - hub }}>
        <svg viewBox={`0 0 ${DIAL} ${DIAL}`} className="ticks">
          <path className="tick-lit" d={HUB_PATH} strokeWidth={side === 'left' ? 5.5 : 9} />
          {side === 'right' &&
            TEETH.map((angle) => (
              <rect
                key={angle}
                x="88"
                y="38"
                width="24"
                height="36"
                rx="8"
                transform={`rotate(${angle} 100 100)`}
                className="music-reel-tooth"
              />
            ))}
        </svg>
        {side === 'left' && (
          <span className="music-reel-album">
            <Album art={scene.art} />
          </span>
        )}
      </span>
    </span>
  );
}

/** How far the tape runs in a second, in px; a tick is two seconds. */
const PX_PER_SECOND = 4;
/** Seconds of tape drawn on each side of the needle, more than the panel shows, and how often a new piece is drawn. */
const REACH = 90;
const PIECE = 30;
/** A longer tick with its time under it, every this many seconds. */
const MARK = 30;

/**
 * The tape: ticks that run under a fixed needle, with the time at every half minute. Drag it to move through the
 * track. Only the piece around the needle is drawn, so a long recording costs the same as a song.
 */
function Tape({ scene }: { scene: Scene }) {
  const { track, playhead, still } = scene;
  const { dragging, handlers } = useScrub(
    scene,
    (event, start) => start.positionMs - ((event.clientX - start.clientX) / PX_PER_SECOND) * 1000,
  );
  const seconds = playhead.positionMs / 1000;
  const around = Math.floor(seconds / PIECE) * PIECE;
  const from = Math.max(0, around - REACH);
  const end = around + PIECE + REACH;
  const last = track.durationMs === null ? end : Math.min(end, track.durationMs / 1000);
  let lit = '';
  let rest = '';
  const marks: number[] = [];
  for (let at = from; at <= last; at += 2) {
    const mark = at % MARK === 0;
    const tick = `M${(at - from) * PX_PER_SECOND} ${mark ? 1.5 : 5}V${mark ? 22 : 18}`;
    if (at <= seconds) lit += tick;
    else rest += tick;
    if (mark) marks.push(at);
  }
  return (
    <div
      className="music-tape"
      data-testid="music-tape"
      data-grip={track.canSeek && track.durationMs !== null ? 'true' : undefined}
      data-jump={still || dragging ? 'true' : undefined}
    >
      <div
        className="music-tape-run"
        style={{ transform: `translateX(${-seconds * PX_PER_SECOND}px)` }}
      >
        <svg
          aria-hidden="true"
          width={(end - from) * PX_PER_SECOND}
          height={40}
          className="ticks"
          strokeWidth={2.2}
          style={{ left: from * PX_PER_SECOND }}
        >
          <path className="tick-rest" d={rest} />
          <path className="tick-lit" d={lit} />
          {marks.map((at) => (
            <text key={at} x={(at - from) * PX_PER_SECOND} y={36} className="figures">
              {clock(at * 1000)}
            </text>
          ))}
        </svg>
      </div>
      <i className="music-tape-needle" />
      <div className="absolute inset-0" data-testid="music-tape-grip" {...handlers} />
      {/* The tape takes the pointer; this is the same slider for the keyboard and VoiceOver. */}
      <Seek scene={scene} style={{ inset: 0, pointerEvents: 'none' }} />
    </div>
  );
}

/** Tape: the notch is a cassette deck, and the track runs from one reel to the other. */
export const tapeLook: Look = {
  Pill: (scene) => (
    <>
      <span className="music-slot music-slot-left">
        <Reel scene={scene} side="left" full={14} />
      </span>
      <span className="music-slot music-slot-right">
        <Reel scene={scene} side="right" full={14} />
      </span>
    </>
  ),
  Message: (scene) => (
    <>
      <span className="absolute left-[18px]" style={{ top: scene.top + 6 }}>
        <Reel scene={scene} side="left" full={31} />
      </span>
      <span className="absolute right-[18px]" style={{ top: scene.top + 6 }}>
        <Reel scene={scene} side="right" full={31} />
      </span>
      <div className="absolute inset-x-[92px] text-center" style={{ top: scene.top + 14 }}>
        <Words scene={scene} sizes={[19]} longestMs={MESSAGE_GLIDE_MS} />
      </div>
    </>
  ),
  Tab: (scene) => (
    <div className="relative h-[226px]">
      <span className="absolute top-0.5 left-1.5">
        <Reel scene={scene} side="left" full={78} />
      </span>
      <span className="absolute top-0.5 right-1.5">
        <Reel scene={scene} side="right" full={78} />
      </span>
      <div className="absolute inset-x-[170px] top-0 flex h-40 flex-col items-center justify-center gap-2.5 text-center">
        <div className="w-full">
          <Words scene={scene} sizes={[28, 22, 18]} maxLines={2} withSource />
        </div>
        <Controls scene={scene} />
        <Times scene={scene} />
      </div>
      <Tape scene={scene} />
    </div>
  ),
  Strip: (scene) => (
    <div className="music-row gap-3">
      <Reel scene={scene} side="left" full={23} />
      <div className="min-w-0 flex-1">
        <Words scene={scene} sizes={[16]} />
      </div>
      <Controls scene={scene} kind="small" />
      <Reel scene={scene} side="right" full={23} />
      <Seek scene={scene} style={{ inset: 'auto 58px 0', height: 10 }} />
    </div>
  ),
};
