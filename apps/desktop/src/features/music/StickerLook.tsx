import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Lapwing } from '@/features/mascot/Lapwing';
import { wavePath } from './progress';
import { Album, Controls, Seek, STAR, Times, Words } from './parts';
import type { Look, Scene } from './scene';

/** The length of one wave, in px. The wave moves by exactly this (`music-wave` in music.css). */
const PERIOD = 48;

/** The album as a sticker with a peeling corner. */
function Sticker({ art, className }: { art: string | null; className: string }) {
  return (
    <span className={`music-sticker ${className}`}>
      <Album art={art} />
    </span>
  );
}

function Star({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d={STAR} />
    </svg>
  );
}

/** The place in the track: what has played is a moving wave, the rest is a flat line, a star is in between. */
function Wave({ scene, width, height }: { scene: Scene; width: number; height: number }) {
  const share = (scene.playhead.progress ?? 0) * 100;
  const box = height * 2 + 6;
  return (
    <div
      className="music-wave"
      style={{ width, height: box }}
      data-testid="music-wave"
      data-progress={scene.playhead.progress ?? undefined}
    >
      <i className="music-wave-rest" style={{ left: `${share}%` }} />
      <span className="music-wave-done" style={{ width: `${share}%` }}>
        <span className="music-wave-run">
          <svg width={width + PERIOD} height={box} aria-hidden="true">
            <path d={wavePath(width + PERIOD, PERIOD, box / 2, height)} />
          </svg>
        </span>
      </span>
      {scene.playhead.progress !== null && (
        <span className="music-wave-head" style={{ left: `${share}%` }}>
          <Star className="h-6 w-6" />
        </span>
      )}
      <Seek scene={scene} style={{ inset: '-6px -8px' }} />
    </div>
  );
}

/** The round badge: the lapwing on air, with its words turning around it. */
function OnAir({ playing, still }: { playing: boolean; still: boolean }) {
  const { t } = useTranslation();
  const ring = useId();
  const moving = playing && !still;
  return (
    <span aria-hidden="true" className="music-badge">
      <svg viewBox="0 0 110 110" className="music-badge-words">
        <defs>
          <path id={ring} d="M55 13a42 42 0 1 1-.1 0" />
        </defs>
        <text>
          <textPath href={`#${ring}`} textLength={258}>
            {t('music.onAir')}
          </textPath>
        </text>
      </svg>
      <span className="music-badge-bird">
        <Lapwing
          mood={playing ? 'idle' : 'sleep'}
          moment={null}
          loop={moving ? 'nod' : null}
          sweat={false}
          still={!moving}
          size={46}
        />
      </span>
    </span>
  );
}

/** Sticker: a poster in the album's colour, with the album stuck on it. */
export const stickerLook: Look = {
  Pill: ({ art, playhead }) => {
    const empty = 100 - (playhead.progress ?? 1) * 100;
    return (
      <>
        <Sticker art={art} className="music-slot music-slot-left music-jig h-6 w-6" />
        {/* The star fills with the place in the track. */}
        <span className="music-slot music-slot-right music-star">
          <Star className="music-star-rest" />
          <span className="music-star-fill" style={{ clipPath: `inset(${empty}% 0 0 0)` }}>
            <Star className="" />
          </span>
        </span>
      </>
    );
  },
  Message: (scene) => (
    <>
      <span className="music-slab" style={{ left: 9, right: 9, bottom: 9, top: scene.top + 4 }} />
      <Sticker
        art={scene.art}
        className="music-slap absolute bottom-[14px] left-[22px] h-[66px] w-[66px]"
      />
      <div
        className="music-on-slab absolute right-[68px] left-[106px]"
        style={{ top: scene.top + 13 }}
      >
        <Words scene={scene} size={21} />
      </div>
      <span className="music-spin absolute right-6 bottom-6 h-9 w-9">
        <Star className="music-ink-star" />
      </span>
    </>
  ),
  Tab: (scene) => (
    <div className="music-on-slab relative h-[200px]">
      <span className="music-slab" style={{ inset: '-8px -10px -6px' }} />
      <Sticker
        key={scene.track.id}
        art={scene.art}
        className="music-slap music-jig absolute top-3 left-2.5 h-[142px] w-[142px]"
      />
      <div className="absolute top-2.5 left-[176px] w-[282px]">
        <Words scene={scene} size={29} lines={2} withSource />
      </div>
      <span className="absolute top-0.5 right-0">
        <OnAir playing={scene.track.playing} still={scene.still} />
      </span>
      <div className="absolute bottom-[34px] left-[168px]">
        <Controls scene={scene} badge={<Star className="music-star-button" />} />
      </div>
      <span className="absolute right-2 bottom-[42px]">
        <Times scene={scene} />
      </span>
      <div className="absolute bottom-1.5 left-[176px]">
        <Wave scene={scene} width={408} height={6} />
      </div>
    </div>
  ),
  Strip: (scene) => (
    <div className="music-row music-on-slab h-[76px]">
      <span className="music-slab" style={{ inset: 0 }} />
      <Sticker art={scene.art} className="music-jig absolute top-2.5 left-3 h-14 w-14" />
      <div className="absolute top-2 right-[136px] left-[84px]">
        <Words scene={scene} size={19} />
      </div>
      <div className="absolute top-3 right-3">
        <Controls scene={scene} kind="small" />
      </div>
      <div className="absolute bottom-1 left-[86px]">
        <Wave scene={scene} width={scene.frame.width - 86 - 24} height={3} />
      </div>
    </div>
  ),
};
