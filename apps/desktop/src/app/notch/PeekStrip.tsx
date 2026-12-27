import { useTranslation } from 'react-i18next';
import { NotchWings } from '@/components/ui/NotchWings';
import { TickRow } from '@/components/ui/ticks/TickRow';
import { MusicPeek } from '@/features/music/MusicViews';
import { formatTime } from '@/features/todos/due';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { Lapwing } from '@/features/mascot/Lapwing';
import type { Mood } from '@/features/mascot/mood';
import { PillBadge } from '@/features/mascot/PillBadge';
import { agentName } from '@/features/mascot/pillWords';
import type { StatusTicks } from '@/features/mascot/statusTicks';
import type { Near } from '@/features/prayer/near';
import type { Track } from '@/lib/ipc/music';
import { Reveal } from './Reveal';

interface PeekStripProps {
  shown: boolean;
  reducedMotion: boolean;
  /** The width of the notch in the middle, where nothing can be read. */
  gap: number;
  /** No camera housing hides the middle: the strip is one line then, and two wings around a real notch (D-149). */
  middleSeen: boolean;
  /** The lapwing's mood, and whether the person has it on. */
  mood: Mood;
  bird: boolean;
  /** How many things need the person. */
  urgent: number;
  ticks: StatusTicks;
  /** The 5 hour limit in percent, and the agent that works, for the line about it. */
  fiveHour: number | null;
  worker: { agent: string | null } | null;
  dueToday: number;
  /** The time of the next todo of today. */
  nextTime: string | null;
  /** The prayer that is near, when the closed notch names it. */
  prayer: Near | null;
  /** What plays, when the closed notch shows it; the strip is about the music then. */
  track: Track | null;
  art: string | null;
}

/**
 * The strip while the pointer is on the notch (D-148): a few words on both sides, and ticks under them: one line, or
 * a half under each wing of a real notch (D-149). The line is the day, the 5 hour limit while an agent works, or the place in the song.
 */
export function PeekStrip(props: PeekStripProps) {
  const { track, art, gap, middleSeen, shown, reducedMotion } = props;
  if (track) {
    return <MusicPeek {...{ track, art, gap, middleSeen, shown, reducedMotion }} />;
  }
  return middleSeen ? <OneLine {...props} /> : <TwoWings {...props} />;
}

/** Around a real notch: a picture and a short word on the left, the number on the right. */
function TwoWings({
  shown,
  gap,
  mood,
  bird,
  urgent,
  ticks,
  fiveHour,
  worker,
  dueToday,
  nextTime,
  prayer,
}: PeekStripProps) {
  const { t, i18n } = useTranslation();
  const limit = !prayer && ticks.about === 'limit' && fiveHour !== null;
  const needsYou = ticks.about === 'needsYou';
  const word = prayer
    ? t(`prayer.names.${prayer.prayer}`)
    : limit
      ? t('notch.wing.limit')
      : needsYou
        ? t(mood === 'approval' ? 'notch.wing.approval' : 'notch.wing.waiting')
        : t('notch.wing.todos', { count: dueToday });
  return (
    <NotchWings
      gap={gap}
      share={ticks.share}
      tone={ticks.tone}
      about={ticks.about}
      left={
        <Reveal show={shown} from="left" className="flex min-w-0 items-center gap-1">
          {limit ? (
            <AgentLogo agent={worker?.agent ?? null} size={14} className="shrink-0" />
          ) : (
            bird && (
              <span className="-ml-0.5 shrink-0">
                <Lapwing mood={mood} moment={null} loop={null} sweat={false} still size={16} />
              </span>
            )
          )}
          <span className="truncate font-semibold">{word}</span>
        </Reveal>
      }
      right={
        <Reveal show={shown} from="right" index={1}>
          {prayer ? (
            <PrayerLeft minutes={prayer.minutes} />
          ) : limit ? (
            <span className="figures font-semibold">{Math.round(fiveHour)}%</span>
          ) : needsYou && urgent > 0 ? (
            <PillBadge badge={{ kind: 'count', value: urgent, alert: false }} />
          ) : (
            nextTime && (
              <span className="font-semibold tabular-nums">
                {formatTime(nextTime, i18n.language)}
              </span>
            )
          )}
        </Reveal>
      }
    />
  );
}

function PrayerLeft({ minutes }: { minutes: number }) {
  const { t } = useTranslation();
  return (
    <span className="font-semibold tabular-nums">{t('prayer.left.minutes', { m: minutes })}</span>
  );
}

/** Where the middle can be seen: the words at both ends of one line of ticks. */
function OneLine({
  shown,
  gap,
  ticks,
  fiveHour,
  worker,
  dueToday,
  nextTime,
  prayer,
}: PeekStripProps) {
  const { t, i18n } = useTranslation();
  const limit = !prayer && ticks.about === 'limit' && fiveHour !== null;
  return (
    <>
      <div
        className="grid h-8 items-center px-3.5"
        style={{ gridTemplateColumns: `minmax(0,1fr) ${gap}px minmax(0,1fr)` }}
      >
        <Reveal show={shown} from="left" className="min-w-0">
          <span className="block truncate font-semibold">
            {prayer
              ? t(`prayer.names.${prayer.prayer}`)
              : limit
                ? agentName(worker?.agent ?? null)
                : t('notch.peekCount', { count: dueToday })}
          </span>
        </Reveal>
        <span />
        <Reveal show={shown} from="right" index={1} className="min-w-0 justify-self-end">
          {prayer ? (
            <PrayerLeft minutes={prayer.minutes} />
          ) : limit ? (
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
