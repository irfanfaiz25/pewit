import { useTranslation } from 'react-i18next';
import { TickRow } from '@/components/ui/ticks/TickRow';
import { MusicPeek } from '@/features/music/MusicViews';
import { formatTime } from '@/features/todos/due';
import type { StatusTicks } from '@/features/mascot/statusTicks';
import type { Track } from '@/lib/ipc/music';
import { Reveal } from './Reveal';

interface PeekStripProps {
  shown: boolean;
  reducedMotion: boolean;
  /** The width of the notch in the middle, where nothing can be read. */
  gap: number;
  ticks: StatusTicks;
  /** The 5 hour limit in percent, and who works, for the line about it. */
  fiveHour: number | null;
  worker: string | null;
  dueToday: number;
  /** The time of the next todo of today. */
  nextTime: string | null;
  /** What plays, when the closed notch shows it; the strip is about the music then. */
  track: Track | null;
}

/**
 * The strip while the pointer is on the notch (D-148): a few words on both sides, and one line of ticks under them.
 * The line is the day, the 5 hour limit while an agent works, or the place in the song.
 */
export function PeekStrip({
  shown,
  reducedMotion,
  gap,
  ticks,
  fiveHour,
  worker,
  dueToday,
  nextTime,
  track,
}: PeekStripProps) {
  const { t, i18n } = useTranslation();
  if (track) {
    return <MusicPeek track={track} gap={gap} shown={shown} reducedMotion={reducedMotion} />;
  }
  const limit = ticks.about === 'limit' && fiveHour !== null;
  return (
    <>
      <div
        className="grid h-8 items-center px-3.5"
        style={{ gridTemplateColumns: `minmax(0,1fr) ${gap}px minmax(0,1fr)` }}
      >
        <Reveal show={shown} from="left" className="min-w-0">
          <span className="block truncate font-semibold">
            {limit ? (worker ?? 'Claude') : t('notch.peekCount', { count: dueToday })}
          </span>
        </Reveal>
        <span />
        <Reveal show={shown} from="right" index={1} className="min-w-0 justify-self-end">
          {limit ? (
            <span className="figures font-semibold">{Math.round(fiveHour)}%</span>
          ) : (
            nextTime && (
              <span className="font-semibold tabular-nums">
                {formatTime(nextTime, i18n.language)}
              </span>
            )
          )}
        </Reveal>
      </div>
      <div
        className="absolute inset-x-4 bottom-1"
        data-testid="peek-ticks"
        data-about={ticks.about}
      >
        <TickRow count={ticks.count} share={ticks.share} tone={ticks.tone} height={6} />
      </div>
    </>
  );
}
