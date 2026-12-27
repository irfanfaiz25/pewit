import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Lapwing } from '@/features/mascot/Lapwing';
import { dayRange, dayTicks, pinsOf, type Moment, type MomentKind, type Pin } from './moments';
import type { Pose } from './homeLead';

const ICONS: Record<MomentKind, IconName> = {
  todo: 'listChecks',
  reminder: 'bell',
  meeting: 'calendar',
  usage: 'bot',
  checkin: 'message',
  prayer: 'moon',
};

/** The width of the line, and the room at its ends so the first and last hour are not cut. */
const WIDTH = 600;
const INSET = 8;
/** Height of the ticks; their hours stand under them. */
const TICKS = 26;

interface DayLineProps {
  moments: readonly Moment[];
  /** Now, in minutes from midnight, and as the person reads it. */
  now: number;
  nowText: string;
  /** Until when a countdown runs (minutes): those ticks are ember. */
  runsUntil?: number | null;
  /** The chosen moment's key; null is now. */
  chosen: string | null;
  onChoose: (key: string | null) => void;
  /** What a moment is called, for its pin. */
  nameOf: (moment: Moment) => string;
  /** How the lapwing stands at now; without it (the setting is Off) a plain mark does. */
  bird: Pose | null;
  still: boolean;
  focusable: boolean;
}

/**
 * Today as a line of clock ticks (D-148): the time that has gone by is lit, the lapwing stands at now, and a pin marks
 * what has a time. Choosing a pin (or the bird) says it in the headline under the line.
 */
export function DayLine({
  moments,
  now,
  nowText,
  runsUntil = null,
  chosen,
  onChoose,
  nameOf,
  bird,
  still,
  focusable,
}: DayLineProps) {
  const { t } = useTranslation();
  const range = dayRange(now, moments);
  const xOf = (minutes: number) =>
    INSET + ((minutes - range.from) / (range.to - range.from)) * (WIDTH - 2 * INSET);
  const nowX = xOf(now);
  const pins = pinsOf(moments, xOf, nowX, WIDTH);
  const runs = (at: number) => runsUntil !== null && at > now && at < runsUntil + range.step;
  const tab = focusable ? 0 : -1;

  const hours: number[] = [];
  for (let at = range.from; at <= range.to; at += 120) hours.push(at);

  /** A pin with several moments goes to its next one each time it is chosen. */
  const choose = (pin: Pin) => {
    const at = pin.moments.findIndex((moment) => moment.key === chosen);
    onChoose(pin.moments[(at + 1) % pin.moments.length]?.key ?? null);
  };

  return (
    <div role="group" aria-label={t('home.day.label')} className="relative h-[104px] shrink-0">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${WIDTH} 104`}
        className="ticks ticks-row absolute inset-0"
      >
        {pins.map((pin) => (
          <path
            key={pin.moments[0]?.key}
            className={
              pin.moments.some((moment) => moment.key === chosen) ? 'tick-lit' : 'tick-rest'
            }
            d={`M${pin.x} 42L${pin.at} 53`}
          />
        ))}
        <g transform="translate(0 58)">
          <path className="tick-rest" d={dayTicks(range, xOf, (at) => at > now && !runs(at))} />
          <path className="tick-lit tick-sweep-along" d={dayTicks(range, xOf, (at) => at <= now)} />
          <path className="tick-lit" data-tone="ember" d={dayTicks(range, xOf, runs)} />
        </g>
      </svg>
      {hours.map((at) => (
        <span
          key={at}
          aria-hidden="true"
          className="figures text-ink-2 absolute w-8 -translate-x-1/2 text-center text-[11px] leading-4"
          style={{ left: xOf(at), top: 58 + TICKS + 4 }}
        >
          {String((at / 60) % 24).padStart(2, '0')}
        </span>
      ))}
      {pins.map((pin) => {
        const [first] = pin.moments;
        if (!first) return null;
        const shown = pin.moments.find((moment) => moment.key === chosen);
        const name =
          pin.moments.length > 1
            ? t('home.day.several', {
                title: nameOf(shown ?? first),
                count: pin.moments.length - 1,
              })
            : nameOf(first);
        return (
          <button
            key={first.key}
            type="button"
            tabIndex={tab}
            aria-pressed={shown !== undefined}
            aria-label={name}
            title={name}
            onClick={() => choose(pin)}
            className={`absolute top-[14px] grid h-7 w-7 -translate-x-1/2 place-items-center rounded-full transition-colors ${
              shown ? 'bg-ink text-notch' : 'bg-raised text-ink hover:text-clay-text'
            }`}
            style={{ left: pin.x }}
          >
            <Icon name={ICONS[(shown ?? first).kind]} size="sm" />
            {pin.moments.length > 1 && (
              <span className="figures bg-ink text-notch absolute -top-1 -right-1 h-3.5 min-w-3.5 rounded-full px-1 text-center text-[9px] leading-[14px] font-bold">
                {pin.moments.length}
              </span>
            )}
          </button>
        );
      })}
      <button
        type="button"
        tabIndex={tab}
        aria-pressed={chosen === null}
        aria-label={t('home.day.now', { time: nowText })}
        title={t('home.day.now', { time: nowText })}
        onClick={() => onChoose(null)}
        className="absolute top-[6px] grid h-[50px] w-[50px] -translate-x-1/2 place-items-end justify-items-center rounded-lg"
        style={{ left: nowX }}
      >
        {bird ? (
          // A new mood is a new bird: its one hop plays again.
          <Lapwing
            key={bird.mood}
            mood={bird.mood}
            moment={still ? null : bird.moment}
            loop={still ? null : bird.loop}
            sweat={false}
            still={still}
            size={50}
          />
        ) : (
          <span className="bg-ink mb-1 h-2.5 w-2.5 rounded-full" />
        )}
      </button>
    </div>
  );
}
