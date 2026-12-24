import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import type { MusicStyle, Track } from '@/lib/ipc/music';
import { LOOKS } from './looks';
import { usePalette } from './palette';
import type { Frame, Scene } from './scene';
import type { Music } from './useMusic';
import { usePlayhead } from './usePlayhead';

/** How often a large view reads the place in the track: often enough to look smooth. */
const SMOOTH_MS = 250;
/** The message about a new track is there for a few seconds only. */
const MESSAGE_MS = 1000;
/**
 * The closed notch moves on every 5 seconds (about 6 px of line in a song). Each redraw makes WebKit's graphics process
 * take a buffer of 66 MB, which it gives back about two seconds later; redrawn every second it never does (KI-056).
 */
export const PILL_MS = 5000;

interface ViewProps {
  music: Pick<Music, 'art' | 'act'>;
  track: Track;
  style: MusicStyle;
  frame: Frame;
  /** The view can be seen; nothing ticks or moves otherwise (D-135). */
  shown: boolean;
  reducedMotion: boolean;
}

function useScene(
  { music, track, frame, shown, reducedMotion }: ViewProps,
  everyMs: number,
): Scene {
  const playhead = usePlayhead(track, music.act, { active: shown, everyMs });
  return {
    track,
    art: music.art,
    playhead,
    frame,
    still: reducedMotion || !shown,
    shown,
    act: music.act,
  };
}

/** Sets the album's colours for what is inside, and stops every motion while paused, hidden or under Reduce Motion. */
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
  const palette = usePalette(art, track.artist + track.title);
  return (
    <div
      {...rest}
      className={`music ${className}`}
      data-paused={track.playing && !still ? undefined : 'true'}
      data-hidden={shown ? undefined : 'true'}
      data-still={still ? 'true' : undefined}
      style={
        {
          '--music-a': palette.a,
          '--music-b': palette.b,
          '--music-c': palette.c,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}

/** The closed notch while music plays. Decorative: the notch's button names what plays. */
export function MusicPill({ middleSeen, ...props }: ViewProps & { middleSeen: boolean }) {
  const scene = useScene(props, PILL_MS);
  const { Pill } = LOOKS[props.style];
  return (
    <Stage scene={scene} className="absolute inset-0" aria-hidden data-testid="music-pill">
      <Pill {...scene} middleSeen={middleSeen} />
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
}: ViewProps & { top: number; onOpen: () => void }) {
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
      <Message {...scene} top={top} />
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

/** Home's row about what plays. */
export function MusicStrip(props: ViewProps) {
  const { t } = useTranslation();
  const scene = useScene(props, SMOOTH_MS);
  const { Strip } = LOOKS[props.style];
  return (
    <section aria-label={t('music.nowPlaying')} className="shrink-0">
      <Stage scene={scene} className="relative" data-testid="music-strip">
        <Strip {...scene} />
      </Stage>
    </section>
  );
}

function PlayingTab(props: ViewProps) {
  const { t } = useTranslation();
  const scene = useScene(props, SMOOTH_MS);
  const { Tab } = LOOKS[props.style];
  return (
    <section aria-label={t('music.nowPlaying')}>
      <Stage scene={scene} className="relative" data-testid="music-tab">
        <Tab {...scene} />
      </Stage>
    </section>
  );
}

/** The Music tab: what plays, or one calm line about why there is nothing to show. */
export function MusicTab({
  music,
  onOpenSettings,
  ...props
}: Omit<ViewProps, 'music' | 'track' | 'style'> & { music: Music; onOpenSettings: () => void }) {
  const { t } = useTranslation();
  const { state, track } = music;
  if (state && track) {
    return <PlayingTab {...props} music={music} track={track} style={state.prefs.style} />;
  }
  const unavailable = state?.status === 'unavailable';
  return (
    <div className="flex min-h-[150px] flex-col items-center justify-center gap-1.5 text-center text-white">
      <Icon name="music" className="h-6 w-6 text-white/45" />
      <p role="status" className="text-[13px] font-medium">
        {t(unavailable ? 'music.unavailable' : 'music.nothing')}
      </p>
      <p className="max-w-[360px] text-[12px] text-white/60">
        {t(unavailable ? 'music.unavailableHint' : 'music.nothingHint')}
      </p>
      {unavailable && (
        <button
          type="button"
          tabIndex={props.shown ? 0 : -1}
          onClick={onOpenSettings}
          className="mt-1 h-7 cursor-default rounded-full bg-white/10 px-3 text-[12px] font-medium text-white/85 hover:bg-white/15"
        >
          {t('settings.open')}
        </button>
      )}
    </div>
  );
}
