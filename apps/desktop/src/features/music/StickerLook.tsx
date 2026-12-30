import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Lapwing } from '@/features/mascot/Lapwing';
import { Album, Controls, MESSAGE_GLIDE_MS, STAR, Times, Words } from './parts';
import type { Look, Scene } from './scene';
import { TrackTicks } from './TrackTicks';

/** The album as a sticker with a peeling corner. */
function Sticker({ art, className }: { art: string | null; className: string }) {
  return (
    <span className={`music-sticker ${className}`}>
      <Album art={art} />
    </span>
  );
}

function Star({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d={STAR} />
    </svg>
  );
}

/** The wave of ticks with a star at the place in the track. */
function Wave({ scene }: { scene: Scene }) {
  const { progress } = scene.playhead;
  return (
    <div className="relative">
      <TrackTicks scene={scene} height={26} wave />
      {progress !== null && (
        <span className="music-wave-head" style={{ left: `${progress * 100}%` }}>
          <Star />
        </span>
      )}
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
      <Lapwing
        mood={playing ? 'idle' : 'sleep'}
        moment={null}
        loop={moving ? 'nod' : null}
        sweat={false}
        still={!moving}
        size={44}
      />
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
            <Star />
          </span>
        </span>
      </>
    );
  },
  Message: (scene) => (
    <div className="music-on-slab">
      <span className="music-slab" style={{ left: 9, right: 9, bottom: 9, top: scene.top + 4 }} />
      <Sticker
        art={scene.art}
        className="music-slap absolute bottom-3.5 left-[22px] h-[58px] w-[58px]"
      />
      <div className="absolute right-[68px] left-24" style={{ top: scene.top + 14 }}>
        <Words scene={scene} sizes={[20]} longestMs={MESSAGE_GLIDE_MS} />
      </div>
      <span className="music-spin absolute right-6 bottom-[26px] h-8 w-8">
        <Star className="music-ink-star" />
      </span>
    </div>
  ),
  Tab: (scene) => (
    <div className="music-on-slab relative h-[226px]">
      <span className="music-slab" style={{ inset: '-4px -6px -2px' }} />
      <Sticker
        key={scene.track.id}
        art={scene.art}
        className="music-slap music-jig absolute top-4 left-3 h-[150px] w-[150px]"
      />
      <div className="absolute top-3 right-[118px] left-[186px]">
        <Words scene={scene} sizes={[36, 26, 20]} maxLines={2} withSource />
      </div>
      <span className="absolute top-2.5 right-2">
        <OnAir playing={scene.track.playing} still={scene.still} />
      </span>
      <div className="absolute bottom-[58px] left-[178px]">
        <Controls scene={scene} badge={<Star className="music-star-button" />} />
      </div>
      <div className="absolute right-3.5 bottom-3.5 left-[186px] flex items-center gap-[18px]">
        <div className="min-w-0 flex-1">
          <Wave scene={scene} />
        </div>
        <Times scene={scene} />
      </div>
    </div>
  ),
  Strip: (scene) => (
    <div className="music-row music-on-slab gap-3 px-2.5">
      <span className="music-slab" style={{ inset: 0 }} />
      <Sticker art={scene.art} className="music-jig h-[42px] w-[42px] shrink-0" />
      <div className="relative min-w-0 flex-1 pb-2">
        <Words scene={scene} sizes={[16]} />
        <div className="absolute inset-x-0 -bottom-1">
          <TrackTicks scene={scene} height={8} wave />
        </div>
      </div>
      <Controls scene={scene} kind="small" />
    </div>
  ),
};
