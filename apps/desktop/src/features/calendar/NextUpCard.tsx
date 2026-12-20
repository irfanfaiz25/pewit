import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import type { CalendarEvent } from '@/lib/ipc/calendar';
import type { Calendar } from './useCalendar';

interface NextUpCardProps {
  calendar: Calendar;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
}

/** The start time as 24 hour digits split around the colon, so the colon can carry the accent. */
function clockParts(startMs: number, language: string): { hour: string; minute: string } {
  const parts = new Intl.DateTimeFormat(language, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(startMs);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { hour: pick('hour'), minute: pick('minute') };
}

/**
 * Home's "Next up" (17E, D-121), after the "Up next" card of the v2 design: the coming meeting gets a card with its
 * start time large and a Join button; any others follow as small rows. It is there only while the switch is on, the
 * permission is granted and something is on or coming within 12 hours; with nothing to say it takes no room.
 */
export function NextUpCard({ calendar, focusable }: NextUpCardProps) {
  const { t, i18n } = useTranslation();
  const { state, events, now } = calendar;
  if (!state?.enabled || state.access !== 'granted' || events.length === 0) return null;
  const tab = focusable ? 0 : -1;
  const [first, ...others] = events;
  if (!first) return null;

  const minutesTo = (event: CalendarEvent) =>
    Math.ceil((event.startMs - (now || event.startMs)) / 60_000);
  const soon = (event: CalendarEvent): string => {
    const minutes = minutesTo(event);
    if (minutes <= 0) return t('home.nextUp.now');
    if (minutes < 60) return t('home.nextUp.inMinutes', { count: minutes });
    const clock = clockParts(event.startMs, i18n.language);
    return `${clock.hour}:${clock.minute}`;
  };
  const titleOf = (event: CalendarEvent) => event.title || t('home.nextUp.untitled');
  const join = (event: CalendarEvent, quiet: boolean) => (
    <button
      type="button"
      tabIndex={tab}
      aria-label={t('home.nextUp.joinLabel', { title: titleOf(event) })}
      className={
        quiet
          ? 'h-6 shrink-0 cursor-default rounded-full bg-white/10 px-2.5 text-[11px] font-medium text-white/85 hover:bg-white/15'
          : 'h-7 shrink-0 cursor-default rounded-full bg-white px-3.5 text-[12px] font-semibold text-black hover:bg-white/90'
      }
      onClick={() => void calendar.join(event.id)}
    >
      {t('home.nextUp.join')}
    </button>
  );
  const clock = clockParts(first.startMs, i18n.language);

  return (
    <section aria-label={t('home.nextUp.title')} className="flex flex-col gap-1.5">
      <div className="relative flex items-center gap-4 overflow-hidden rounded-[18px] bg-gradient-to-br from-white/[0.09] to-white/[0.03] px-4 py-3 ring-1 ring-white/[0.07] ring-inset">
        <span
          aria-hidden="true"
          className="bg-clay/30 pointer-events-none absolute -top-10 -right-8 h-28 w-28 rounded-full blur-2xl"
        />
        <p
          aria-hidden="true"
          className="relative font-mono text-[34px] leading-none font-semibold tracking-tight text-white tabular-nums"
        >
          {clock.hour}
          <span className="text-clay-text">:</span>
          {clock.minute}
        </p>
        <div className="relative flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-clay-text truncate font-mono text-[10px] tracking-[0.18em] uppercase">
            {minutesTo(first) <= 0 ? t('home.nextUp.happening') : t('home.nextUp.title')}
            {minutesTo(first) > 0 && minutesTo(first) < 60 && ` · ${soon(first)}`}
          </p>
          <p className="truncate text-[14px] font-semibold text-white/95">{titleOf(first)}</p>
        </div>
        {first.canJoin && <span className="relative">{join(first, false)}</span>}
      </div>
      {others.length > 0 && (
        <ul className="flex flex-col gap-1">
          {others.map((event) => (
            <li
              key={event.id}
              className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-1.5"
            >
              <span
                aria-hidden="true"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
              >
                <Icon name="calendar" size="sm" className="h-3 w-3" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-[12px]">
                <span className="truncate font-semibold text-white/95">{titleOf(event)}</span>
                <span className="truncate text-white/60">{soon(event)}</span>
              </span>
              {event.canJoin && join(event, true)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
