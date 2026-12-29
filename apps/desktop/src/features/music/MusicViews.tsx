import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { NotchWings } from '@/components/ui/NotchWings';
import { TickRow } from '@/components/ui/ticks/TickRow';
import { WorkBars } from '@/components/ui/WorkBars';
import { PillButton } from '@/components/ui/PillButton';
import type { MusicStyle, Track } from '@/lib/ipc/music';
import { LOOKS } from './looks';
import { useAlbumColour } from './palette';
import { Album } from './parts';
import { clock, positionAt, progressOf, trackTicks } from './progress';
import type { Frame, Scene } from './scene';
import type { Music } from './useMusic';
import { GlideLine } from './SongTitle';
import { usePlayhead } from './usePlayhead';

/** How often a large view reads the place in the track: often enough to look smooth. */
const SMOOTH_MS = 250;
/** The message about a new track is there for a few seconds only. */
const MESSAGE_MS = 1000;
/**
 * The closed notch moves on every 5 seconds (two or three ticks). Each redraw makes WebKit's graphics process
 * take a buffer of 66 MB, which it gives back about two seconds later; redrawn every second it never does (KI-056).
 */
export const PILL_MS = 5000;

/** The most ticks that fit in the strip under the pointer. */
const PEEK_TICKS = 80;

interface ViewProps {
  music: Pick<Music, 'art' | 'act'>;
  track: Track;
  style: MusicStyle;
  /** The view can be seen; nothing ticks or moves otherwise (D-135). */
  shown: boolean;
  reducedMotion: boolean;
}

interface FramedProps extends ViewProps {
  frame: Frame;
}

function useScene({ music, track, shown, reducedMotion }: ViewProps, everyMs: number): Scene {
  const playhead = usePlayhead(track, music.act, { active: shown, everyMs });
  return {
    track,
    art: music.art,
    playhead,
    still: reducedMotion || !shown,
    shown,
    act: music.act,
  };
}

/** Sets the album's colour for what is inside, and stops every motion while paused, hidden or under Reduce Motion. */
function Stage({
  scene,
  className,
  children,
  ...rest
}: {
  scene: Scene;
  className: string;
  children: ReactNode;
  'aria-hidden'?: boolean;
  'data-testid': string;
}) {
  const { track, art, still, shown } = scene;
  const colour = useAlbumColour(art, track.artist + track.title);
  return (
    <div
      {...rest}
      className={`music ${className}`}
      data-paused={track.playing && !still ? undefined : 'true'}
      data-hidden={shown ? undefined : 'true'}
      data-still={still ? 'true' : undefined}
      style={{ '--music-c': colour } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** The closed notch while music plays. Decorative: the notch's button names what plays. */
export function MusicPill({ middleSeen, ...props }: FramedProps & { middleSeen: boolean }) {
  const scene = useScene(props, PILL_MS);
  const { Pill } = LOOKS[props.style];
  return (
    <Stage scene={scene} className="absolute inset-0" aria-hidden data-testid="music-pill">
      <Pill {...scene} frame={props.frame} middleSeen={middleSeen} />
      {middleSeen && (
        <span className="music-pill-title">
          <span className="truncate">{props.track.title}</span>
        </span>
      )}
    </Stage>
  );
}

/** The island when a new track starts. A click opens the Music tab. */
export function MusicMessage({
  top,
  onOpen,
  ...props
}: FramedProps & { top: number; onOpen: () => void }) {
  const { t } = useTranslation();
  const scene = useScene(props, MESSAGE_MS);
  const { Message } = LOOKS[props.style];
  return (
    // Another track is another message: the album comes in again.
    <Stage
      key={props.track.id}
      scene={scene}
      className="absolute inset-0"
      data-testid="music-message"
    >
      <Message {...scene} frame={props.frame} top={top} />
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('music.open', { title: props.track.title })}
        onClick={onOpen}
        className="absolute inset-0 cursor-default"
      />
    </Stage>
  );
}

/**
 * The strip while the pointer is on the notch (D-148): the title, bars that move, and the song as a line of ticks.
 * Around a real notch a title does not fit in a wing: the album and the time so far stand there instead (D-149).
 */
export function MusicPeek({
  track,
  art,
  gap,
  middleSeen,
  shown,
  reducedMotion,
}: Pick<ViewProps, 'track' | 'shown' | 'reducedMotion'> & {
  art: string | null;
  gap: number;
  middleSeen: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const moving = shown && track.playing;
  useEffect(() => {
    if (!shown) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = moving ? setInterval(() => setNow(Date.now()), MESSAGE_MS) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [shown, moving, track]);
  const colour = useAlbumColour(art, track.artist + track.title);
  const position = positionAt(track, now);
  const share = progressOf(track, position) ?? 0;
  const bars = <WorkBars still={reducedMotion || !moving} height={12} />;
  if (!middleSeen) {
    return (
      <NotchWings
        gap={gap}
        share={share}
        about="music"
        left={
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className="music h-4 w-4 shrink-0 overflow-hidden rounded-[4px]"
              style={{ '--music-c': colour } as CSSProperties}
            >
              <Album art={art} />
            </span>
            <span className="figures truncate font-semibold">{clock(position)}</span>
          </span>
        }
        right={bars}
      />
    );
  }
  return (
    <>
      <div
        className="grid h-8 items-center px-3.5"
        style={{ gridTemplateColumns: `minmax(0,1fr) ${gap}px minmax(0,1fr)` }}
      >
        <span title={track.title} className="min-w-0 font-semibold">
          {/* The strip is there because the pointer is on the notch. */}
          <GlideLine key={track.title} text={track.title} still={reducedMotion || !moving} fresh />
        </span>
        <span />
        <span className="justify-self-end">{bars}</span>
      </div>
      <div className="absolute inset-x-4 bottom-1" data-testid="peek-ticks" data-about="music">
        <TickRow count={trackTicks(track.durationMs, PEEK_TICKS)} share={share} height={6} />
      </div>
    </>
  );
}

/** Home's row about what plays. */
export function MusicStrip(props: ViewProps) {
  const { t } = useTranslation();
  const scene = useScene(props, SMOOTH_MS);
  const { Strip } = LOOKS[props.style];
  return (
    <section aria-label={t('music.nowPlaying')} className="min-w-0 flex-1">
      <Stage scene={scene} className="relative" data-testid="music-strip">
        <Strip {...scene} />
      </Stage>
    </section>
  );
}

function PlayingTab(props: FramedProps) {
  const { t } = useTranslation();
  const scene = useScene(props, SMOOTH_MS);
  const { Tab } = LOOKS[props.style];
  return (
    <section aria-label={t('music.nowPlaying')}>
      <Stage scene={scene} className="relative" data-testid="music-tab">
        <Tab {...scene} frame={props.frame} />
      </Stage>
    </section>
  );
}

/** The Music tab: what plays, or one calm line about why there is nothing to show. */
export function MusicTab({
  music,
  onOpenSettings,
  ...props
}: Omit<FramedProps, 'music' | 'track' | 'style'> & { music: Music; onOpenSettings: () => void }) {
  const { t } = useTranslation();
  const { state, track } = music;
  if (state && track) {
    return <PlayingTab {...props} music={music} track={track} style={state.prefs.style} />;
  }
  const unavailable = state?.status === 'unavailable';
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-1.5 text-center">
      <Icon name="music" className="h-6 w-6 text-ink-2" />
      <p role="status" className="text-[13px] font-medium">
        {t(unavailable ? 'music.unavailable' : 'music.nothing')}
      </p>
      <p className="max-w-[360px] text-[12px] text-ink-2">
        {t(unavailable ? 'music.unavailableHint' : 'music.nothingHint')}
      </p>
      {unavailable && (
        <PillButton size="sm" tabIndex={props.shown ? 0 : -1} onClick={onOpenSettings}>
          {t('settings.open')}
        </PillButton>
      )}
    </div>
  );
}
