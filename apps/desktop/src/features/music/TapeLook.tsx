import { reelRadius } from './progress';
import { Album, Controls, Seek, Times, Words } from './parts';
import type { Look, Scene } from './scene';

const TEETH = [0, 60, 120, 180, 240, 300];

/**
 * One reel, `full` px in radius when it holds all the tape. The left one carries the album in its hub and empties as
 * the track plays; the right one fills. A track of unknown length has half on each.
 */
function Reel({
  scene,
  side,
  hub,
  full,
}: {
  scene: Scene;
  side: 'left' | 'right';
  hub: number;
  full: number;
}) {
  const played = scene.playhead.progress ?? 0.5;
  const radius = reelRadius(hub, full, side === 'left' ? 1 - played : played);
  const size = full * 2;
  const inner = { inset: full - hub };
  return (
    <span
      aria-hidden="true"
      className="music-reel"
      style={{ width: size, height: size }}
      data-testid={`reel-${side}`}
      data-radius={Math.round(radius * 10) / 10}
    >
      <svg viewBox={`0 0 ${size} ${size}`}>
        <circle cx={full} cy={full} r={radius} className="music-reel-tape" />
        <circle cx={full} cy={full} r={hub + (radius - hub) * 0.6} className="music-reel-groove" />
        <circle cx={full} cy={full} r={hub} className="music-reel-hub" />
      </svg>
      <span className="music-reel-turn" style={inner}>
        <svg viewBox="-50 -50 100 100">
          <circle r="47" className="music-reel-ring" data-dashed={side === 'left' || undefined} />
          {side === 'right' &&
            TEETH.map((angle) => (
              <rect
                key={angle}
                x="-5"
                y="-42"
                width="10"
                height="16"
                rx="3"
                transform={`rotate(${angle})`}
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

/** Tape: the notch is a cassette deck, and the tape runs behind it from one reel to the other. */
export const tapeLook: Look = {
  Pill: (scene) => (
    <>
      <i className="music-tape-line" style={{ bottom: 1, left: 22, right: 22 }} />
      <span className="music-slot music-slot-left">
        <Reel scene={scene} side="left" hub={10} full={15} />
      </span>
      <span className="music-slot music-slot-right">
        <Reel scene={scene} side="right" hub={6} full={15} />
      </span>
    </>
  ),
  Message: (scene) => (
    <>
      <i className="music-tape-line" style={{ bottom: 7, left: 54, right: 54 }} />
      <span className="absolute bottom-2 left-5">
        <Reel scene={scene} side="left" hub={23} full={33} />
      </span>
      <span className="absolute right-5 bottom-2">
        <Reel scene={scene} side="right" hub={13} full={33} />
      </span>
      <div
        className="absolute right-[100px] left-[100px] text-center"
        style={{ top: scene.top + 14 }}
      >
        <Words scene={scene} size={19} />
      </div>
    </>
  ),
  Tab: (scene) => (
    <div className="relative h-[178px]">
      <span className="absolute top-0 left-0">
        <Reel scene={scene} side="left" hub={52} full={80} />
      </span>
      <span className="absolute top-0 right-0">
        <Reel scene={scene} side="right" hub={28} full={80} />
      </span>
      {/* The tape and the head it runs over; the slider lies on it. */}
      <div className="absolute bottom-0 left-20 h-[22px] w-[440px]">
        <i className="music-tape-line" style={{ bottom: 5, left: 0, right: 0, height: 4 }} />
        <i className="music-tape-roller" style={{ left: 74 }} />
        <i className="music-tape-roller" style={{ right: 74 }} />
        <i className="music-tape-head" />
        <Seek scene={scene} style={{ inset: '0 90px' }} />
      </div>
      <div className="absolute inset-x-[172px] top-0.5 flex h-[146px] flex-col items-center justify-center gap-1.5 text-center">
        <div className="w-full">
          <Words scene={scene} size={24} lines={2} withSource />
        </div>
        <Controls scene={scene} />
        <Times scene={scene} />
      </div>
    </div>
  ),
  Strip: (scene) => (
    <div className="music-row music-row-plain h-16">
      <i className="music-tape-line" style={{ bottom: 3, left: 38, right: 38 }} />
      <span className="absolute top-1 left-2.5">
        <Reel scene={scene} side="left" hub={20} full={28} />
      </span>
      <span className="absolute top-1 right-2.5">
        <Reel scene={scene} side="right" hub={11} full={28} />
      </span>
      <div className="absolute top-2.5 right-[196px] left-20">
        <Words scene={scene} size={18} />
      </div>
      <div className="absolute top-[17px] right-20">
        <Controls scene={scene} kind="small" />
      </div>
      <Seek scene={scene} style={{ inset: '52px 80px 0' }} />
    </div>
  ),
};
