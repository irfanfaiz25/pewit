import { useRef, type PointerEvent } from 'react';
import { edgePath } from './progress';
import { Album, Controls, Seek, Times, Words } from './parts';
import type { Frame, Look, Scene } from './scene';

/** The path's own unit: every length on it is a share of this. */
const UNIT = 1000;
/** From the shape's edge to the middle of the line: the dot on it (6 px) is never cut off. */
const INSET = 3;
/** How many points of the edge a click is compared with. */
const SAMPLES = 240;

/** The line of light around the shape: how far the track is. A click on it goes there. */
function Edge({ scene, frame, seekable }: { scene: Scene; frame: Frame; seekable?: boolean }) {
  const { playhead, track } = scene;
  const line = useRef<SVGPathElement>(null);
  const path = edgePath(frame, INSET);
  const at = (playhead.progress ?? 0) * UNIT;
  const known = playhead.progress !== null;
  const goTo = (event: PointerEvent) => {
    const node = line.current;
    const matrix = node?.getScreenCTM?.();
    if (!node || !matrix || track.durationMs === null) return;
    const length = node.getTotalLength();
    let best = Infinity;
    let share = 0;
    for (let i = 0; i <= SAMPLES; i += 1) {
      const point = node.getPointAtLength((length * i) / SAMPLES);
      const dx = point.x * matrix.a + matrix.e - event.clientX;
      const dy = point.y * matrix.d + matrix.f - event.clientY;
      const distance = dx * dx + dy * dy;
      if (distance < best) {
        best = distance;
        share = i / SAMPLES;
      }
    }
    playhead.seek(share * track.durationMs);
  };
  return (
    <svg
      aria-hidden="true"
      className="music-edge"
      width={frame.width}
      height={frame.height}
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      data-testid="music-edge"
      data-progress={playhead.progress ?? undefined}
    >
      <path d={path} className="music-edge-rest" />
      {known && (
        <>
          <path
            d={path}
            pathLength={UNIT}
            strokeDasharray={`${at} ${2 * UNIT}`}
            className="music-edge-glow"
          />
          <path
            d={path}
            pathLength={UNIT}
            strokeDasharray={`${at} ${2 * UNIT}`}
            className="music-edge-lit"
          />
          {/* A dash of no length with round ends is a dot that sits on the line. */}
          <path
            d={path}
            pathLength={UNIT}
            strokeDasharray={`0.01 ${2 * UNIT}`}
            strokeDashoffset={-at}
            className="music-edge-head"
          />
        </>
      )}
      {seekable && track.canSeek && (
        <path ref={line} d={path} className="music-edge-hit" onPointerDown={goTo} />
      )}
    </svg>
  );
}

/** Soft clouds in the album's colours. */
function Blobs() {
  return (
    <>
      <i className="music-blob" data-n="1" />
      <i className="music-blob" data-n="2" />
      <i className="music-blob" data-n="3" />
    </>
  );
}

function Card({ art, foil }: { art: string | null; foil?: boolean }) {
  return (
    <span className="music-card">
      <Album art={art} />
      {foil && <i className="music-foil" />}
    </span>
  );
}

/** The longest text that runs across the tab; the whole of it is in the title under the album. */
const RUNNING_MAX = 60;
const running = (text: string, times: number) =>
  `${text.length > RUNNING_MAX ? `${text.slice(0, RUNNING_MAX)}…` : text} ✦ `.repeat(times);
/** Enough copies to be wider than the panel twice, so the loop has no seam. An even number: it moves by half. */
const copies = (text: string) => Math.max(2, Math.ceil(48 / Math.max(4, text.length))) * 2;

/** Aura (the default): the island's own edge glows with the place in the track. */
export const auraLook: Look = {
  Pill: (scene) => (
    <>
      <Edge scene={scene} frame={scene.frame} />
      <span className="music-slot music-slot-left h-[21px] w-[21px]">
        <Card art={scene.art} />
      </span>
      <span className="music-slot music-slot-right music-gum">
        <i />
      </span>
    </>
  ),
  Message: (scene) => (
    <>
      <span className="music-clip">
        <Blobs />
      </span>
      <Edge scene={scene} frame={scene.frame} />
      <span className="music-flip absolute left-6 h-[58px] w-[58px]" style={{ top: scene.top + 4 }}>
        <Card art={scene.art} />
      </span>
      <div className="absolute right-6 left-[106px]" style={{ top: scene.top + 12 }}>
        <Words scene={scene} size={20} />
      </div>
    </>
  ),
  Tab: AuraTab,
  Strip: (scene) => (
    <div className="music-row h-[70px]">
      <span className="music-clip music-dim">
        <Blobs />
      </span>
      <Edge scene={scene} frame={{ ...scene.frame, height: 70 }} seekable />
      <span className="absolute top-[11px] left-3.5 h-12 w-12">
        <Card art={scene.art} />
      </span>
      <div className="absolute top-4 right-[150px] left-20">
        <Words scene={scene} size={18} />
      </div>
      <div className="music-glass absolute top-[15px] right-3">
        <Controls scene={scene} kind="small" />
      </div>
      <Seek scene={scene} style={{ inset: '54px 80px 4px' }} />
    </div>
  ),
};

function AuraTab(scene: Scene) {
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
    <div className="relative h-48" onPointerMove={tilt}>
      <div className="music-bleed" style={{ width: frame.width, height: frame.height }}>
        <span className="music-clip" aria-hidden="true">
          <Blobs />
          <span className="music-run" style={{ top: 50 }}>
            {running(track.title, copies(track.title))}
          </span>
          <span className="music-run" data-back="true" style={{ top: 120 }}>
            {running(artist, copies(artist))}
          </span>
          <i className="music-shade" />
        </span>
        <Edge scene={scene} frame={frame} seekable />
      </div>
      <div ref={card} key={track.id} className="music-tilt music-flip">
        <Card art={art} foil />
      </div>
      <div className="absolute bottom-1 left-1 w-[250px]">
        <Words scene={scene} size={19} withSource />
      </div>
      <div className="absolute right-1 bottom-0 flex items-center gap-3">
        <Times scene={scene} />
        <div className="music-glass">
          <Controls scene={scene} />
        </div>
      </div>
      {/* The edge takes the pointer; this is the same slider for the keyboard and VoiceOver. */}
      <Seek scene={scene} style={{ inset: 'auto 0 -12px 0', pointerEvents: 'none' }} />
    </div>
  );
}
