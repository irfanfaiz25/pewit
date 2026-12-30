import { useRef, type PointerEvent } from 'react';
import { litCount } from '@/components/ui/ticks/geometry';
import { WorkBars } from '@/components/ui/WorkBars';
import { edgeTicks, edgeWalk, nearestShare, type TickSize } from './edge';
import { Album, Controls, MESSAGE_GLIDE_MS, Seek, Times, Words } from './parts';
import { trackTicks } from './progress';
import type { Frame, FramedScene, Look, Scene } from './scene';
import { TrackTicks } from './TrackTicks';
import { useScrub } from './useScrub';

/** The ticks of each place: their size, their thickness and the least distance between two of them, in px. */
interface EdgeSize extends TickSize {
  weight: number;
  apart: number;
}
const PILL: EdgeSize = { inset: 2.5, length: 3, weight: 1.6, apart: 3 };
const MESSAGE: EdgeSize = { inset: 4, length: 6, weight: 2.2, apart: 4.6 };
const TAB: EdgeSize = { inset: 4, length: 9, weight: 2.6, apart: 7 };

/** The track as ticks along the shape's own edge: the lit ones have played. */
function Edge({
  scene,
  frame,
  size,
  glow = false,
}: {
  scene: Scene;
  frame: Frame;
  size: EdgeSize;
  /** A soft light behind the lit ticks. */
  glow?: boolean;
}) {
  const { progress } = scene.playhead;
  const walk = edgeWalk(frame);
  const count = trackTicks(scene.track.durationMs, walk.length / size.apart);
  const lit = litCount(count, progress ?? 0);
  const done = edgeTicks(walk, count, 0, lit, size);
  const box = {
    width: frame.width,
    height: frame.height,
    viewBox: `0 0 ${frame.width} ${frame.height}`,
    strokeWidth: size.weight,
  };
  return (
    <>
      {glow && (
        <svg {...box} aria-hidden="true" className="ticks tick-glow music-edge">
          <path className="tick-lit" d={done} />
        </svg>
      )}
      <svg
        {...box}
        aria-hidden="true"
        className="ticks music-edge"
        data-testid="music-edge"
        data-progress={progress ?? undefined}
      >
        <path className="tick-rest" d={edgeTicks(walk, count, lit, count, size)} />
        <path className="tick-lit" d={done} />
      </svg>
    </>
  );
}

/** The ring around the panel that takes the pointer: press or drag along the edge to move through the track. */
function EdgeGrip({ scene, frame }: { scene: Scene; frame: Frame }) {
  const box = useRef<SVGSVGElement>(null);
  const walk = edgeWalk(frame);
  const { handlers } = useScrub(scene, (event) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return scene.playhead.positionMs;
    const share = nearestShare(walk, event.clientX - rect.left, event.clientY - rect.top);
    return share * (scene.track.durationMs ?? 0);
  });
  if (!scene.track.canSeek || scene.track.durationMs === null) return null;
  const path = Array.from({ length: 121 }, (_, index) => {
    const { x, y, inX, inY } = walk.at((index / 120) * walk.length);
    return `${index ? 'L' : 'M'}${(x + inX * 8).toFixed(1)} ${(y + inY * 8).toFixed(1)}`;
  }).join('');
  return (
    <svg
      ref={box}
      aria-hidden="true"
      className="music-edge music-edge-grip"
      width={frame.width}
      height={frame.height}
    >
      <path d={path} data-testid="music-edge-grip" {...handlers} />
    </svg>
  );
}

function Card({ art }: { art: string | null }) {
  return (
    <span className="music-card">
      <Album art={art} />
    </span>
  );
}

/** The longest text that runs across the tab; the whole of it is in the title under the album. */
const RUNNING_MAX = 60;
const running = (text: string, times: number) =>
  `${text.length > RUNNING_MAX ? `${text.slice(0, RUNNING_MAX)}…` : text} ✦ `.repeat(times);
/** Enough copies to be wider than the panel twice, so the loop has no seam. An even number: it moves by half. */
const copies = (text: string) => Math.max(2, Math.ceil(48 / Math.max(4, text.length))) * 2;

/** Aura (the default): the track runs along the island's own edge, two seconds a tick. */
export const auraLook: Look = {
  Pill: (scene) => (
    <>
      <Edge scene={scene} frame={scene.frame} size={PILL} />
      <span className="music-slot music-slot-left -mt-[2px] h-[18px] w-[18px]">
        <Card art={scene.art} />
      </span>
      <span className="music-slot music-slot-right music-bars">
        <WorkBars still={scene.still} />
      </span>
    </>
  ),
  Message: (scene) => (
    <>
      <Edge scene={scene} frame={scene.frame} size={MESSAGE} glow />
      <span className="music-flip absolute left-6 h-[52px] w-[52px]" style={{ top: scene.top + 6 }}>
        <Card art={scene.art} />
      </span>
      <div className="absolute right-6 left-24" style={{ top: scene.top + 12 }}>
        <Words scene={scene} sizes={[19]} longestMs={MESSAGE_GLIDE_MS} />
      </div>
    </>
  ),
  Tab: AuraTab,
  Strip: (scene) => (
    <div className="music-row gap-3">
      <span className="h-10 w-10 shrink-0">
        <Card art={scene.art} />
      </span>
      <div className="min-w-0 flex-1">
        <Words scene={scene} sizes={[16]} />
      </div>
      <Controls scene={scene} kind="small" />
      <div className="absolute inset-x-0 bottom-0">
        <TrackTicks scene={scene} height={5} />
      </div>
    </div>
  ),
};

function AuraTab(scene: FramedScene) {
  const { track, art, frame, still } = scene;
  const card = useRef<HTMLDivElement>(null);
  const tilt = (event: PointerEvent) => {
    const node = card.current;
    if (still || !node) return;
    const box = node.getBoundingClientRect();
    const share = (value: number) => Math.max(-1, Math.min(1, value));
    const x = share((event.clientX - box.left - box.width / 2) / 240);
    const y = share((event.clientY - box.top - box.height / 2) / 150);
    node.style.setProperty('--tilt-y', `${x * 28}deg`);
    node.style.setProperty('--tilt-x', `${y * -22}deg`);
  };
  const artist = track.artist || track.source || track.title;
  return (
    <div className="relative h-[222px]" onPointerMove={tilt}>
      <span className="music-clip" aria-hidden="true">
        <span className="music-run" style={{ top: 8 }}>
          {running(track.title, copies(track.title))}
        </span>
        <span className="music-run" data-back="true" style={{ top: 84 }}>
          {running(artist, copies(artist))}
        </span>
      </span>
      <div className="music-bleed" style={{ width: frame.width, height: frame.height }}>
        <Edge scene={scene} frame={frame} size={TAB} glow />
        <EdgeGrip scene={scene} frame={frame} />
      </div>
      <div ref={card} key={track.id} className="music-tilt music-flip">
        <Card art={art} />
      </div>
      <div className="absolute bottom-2.5 left-2.5 w-[230px]">
        <Words scene={scene} sizes={[20, 17]} maxLines={2} withSource />
      </div>
      <div className="absolute right-2 bottom-1.5 flex items-center gap-3.5">
        <Times scene={scene} />
        <Controls scene={scene} />
      </div>
      {/* The edge takes the pointer; this is the same slider for the keyboard and VoiceOver. */}
      <Seek scene={scene} style={{ inset: 'auto 0 -4px 0', pointerEvents: 'none' }} />
    </div>
  );
}
