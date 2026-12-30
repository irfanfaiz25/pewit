import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { clock } from './progress';
import type { Scene } from './scene';
import { SongTitle } from './SongTitle';

/** The four-pointed star of the Sticker look (24 x 24). */
export const STAR = 'M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0Z';

const GLYPHS = {
  previous: 'M6 5h2v14H6zM20 5v14L9 12z',
  next: 'M16 5h2v14h-2zM4 5l11 7-11 7z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
} as const;

function Glyph({ name }: { name: keyof typeof GLYPHS }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="relative h-[15px] w-[15px] fill-current">
      <path d={GLYPHS[name]} />
    </svg>
  );
}

/** The album. Without artwork (or with one that cannot be drawn) it is a cover in the track's colours. */
export function Album({ art }: { art: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (art && broken !== art) {
    return (
      <img
        src={art}
        alt=""
        draggable={false}
        onError={() => setBroken(art)}
        className="music-album"
      />
    );
  }
  return (
    <span className="music-album music-album-none" data-testid="album-none">
      <Icon name="music" className="h-2/5 w-2/5" />
    </span>
  );
}

/** A song that has played for less than this has just started: its title may glide by itself. */
const JUST_STARTED_MS = 10_000;
/** The message about a new song is there for four seconds: by then the end of its title has been seen for a while. */
export const MESSAGE_GLIDE_MS = 6500;

/** Title and artist. The title is the poster lettering all looks share. */
export function Words({
  scene,
  sizes,
  maxLines = 1,
  withSource = false,
  longestMs,
}: {
  scene: Scene;
  /** The sizes the title may have, from large to small, in px; on one line it is the first. */
  sizes: readonly [number, ...number[]];
  maxLines?: 1 | 2;
  /** Names the app too, where there is room. */
  withSource?: boolean;
  /** Where the title is there for a moment only: how long its glide may take. */
  longestMs?: number;
}) {
  const { artist, source, title } = scene.track;
  const under = (withSource ? [artist, source] : [artist || source]).filter(Boolean).join(', ');
  return (
    <div className="min-w-0">
      <SongTitle
        key={title}
        title={title}
        sizes={sizes}
        maxLines={maxLines}
        still={scene.still || !scene.track.playing}
        fresh={scene.playhead.positionMs < JUST_STARTED_MS}
        longestMs={longestMs}
      />
      {under && <p className="music-artist truncate">{under}</p>}
    </div>
  );
}

/** "1:10 / 3:44"; only the time so far when the length is not known. */
export function Times({ scene }: { scene: Scene }) {
  const { playhead, track } = scene;
  return (
    <span className="music-times figures" data-testid="music-times">
      {clock(playhead.positionMs)}
      {track.durationMs !== null && ` / ${clock(track.durationMs)}`}
    </span>
  );
}

/** Previous, play or pause, next. A button the player does not take is dimmed. `badge` draws behind the middle one. */
export function Controls({
  scene,
  kind = 'full',
  badge,
}: {
  scene: Scene;
  kind?: 'full' | 'small';
  badge?: ReactNode;
}) {
  const { t } = useTranslation();
  const { track, act, shown } = scene;
  const tabIndex = shown ? 0 : -1;
  const main = track.playing ? 'pause' : 'play';
  return (
    <div role="group" aria-label={t('music.controls')} className="music-controls" data-kind={kind}>
      <button
        type="button"
        tabIndex={tabIndex}
        aria-label={t('music.previous')}
        disabled={!track.canPrevious}
        onClick={() => void act({ do: 'previous' })}
      >
        <Glyph name="previous" />
      </button>
      <button
        type="button"
        tabIndex={tabIndex}
        aria-label={t(`music.${main}`)}
        disabled={!track.canPlayPause}
        className="music-main"
        data-badge={badge ? 'true' : undefined}
        onClick={() => void act({ do: 'play_pause' })}
      >
        {badge}
        <Glyph name={main} />
      </button>
      <button
        type="button"
        tabIndex={tabIndex}
        aria-label={t('music.next')}
        disabled={!track.canNext}
        onClick={() => void act({ do: 'next' })}
      >
        <Glyph name="next" />
      </button>
    </div>
  );
}

/** A change that is not a drag (the keyboard, VoiceOver) moves the track after this long without another one. */
export const SETTLE_MS = 300;

/**
 * The place in the track as a real slider, invisible over whatever a look draws for it, so the keyboard and VoiceOver
 * work the same in every look. The track moves when the person is done, not at every step on the way. Nothing when the
 * player cannot be moved.
 */
export function Seek({ scene, style }: { scene: Scene; style?: CSSProperties }) {
  const { t } = useTranslation();
  const { track, playhead, shown } = scene;
  const { durationMs } = track;
  const dragging = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  if (!track.canSeek || durationMs === null) return null;
  const drop = (event: PointerEvent<HTMLInputElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    playhead.seek(Number(event.currentTarget.value));
  };
  return (
    <input
      type="range"
      className="music-seek"
      style={style}
      min={0}
      max={durationMs}
      step={5000}
      value={playhead.positionMs}
      tabIndex={shown ? 0 : -1}
      aria-label={t('music.seek')}
      aria-valuetext={t('music.at', {
        position: clock(playhead.positionMs),
        duration: clock(durationMs),
      })}
      onPointerDown={() => (dragging.current = true)}
      onPointerUp={drop}
      onPointerCancel={drop}
      onChange={(event) => {
        const ms = Number(event.target.value);
        playhead.preview(ms);
        clearTimeout(settle.current);
        if (!dragging.current) settle.current = setTimeout(() => playhead.seek(ms), SETTLE_MS);
      }}
    />
  );
}
