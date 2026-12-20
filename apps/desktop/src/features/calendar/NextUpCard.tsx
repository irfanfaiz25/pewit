import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import type { Calendar } from './useCalendar';

interface NextUpCardProps {
  calendar: Calendar;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
}

/**
 * Home's "Next up" (17E, D-121): the next meetings, each with a Join button when it has a link of a known video-call
 * host. Shown only while the switch is on and the permission is granted; it never asks for anything itself.
 */
export function NextUpCard({ calendar, focusable }: NextUpCardProps) {
  const { t, i18n } = useTranslation();
  const { state, events, now } = calendar;
  if (!state?.enabled || state.access !== 'granted') return null;
  const tab = focusable ? 0 : -1;
  // "Now", "in 12 min", or the clock time for a later event.
  const startText = (startMs: number): string => {
    const minutes = Math.ceil((startMs - (now || startMs)) / 60_000);
    if (minutes <= 0) return t('home.nextUp.now');
    if (minutes < 60) return t('home.nextUp.inMinutes', { count: minutes });
    return new Intl.DateTimeFormat(i18n.language, { hour: 'numeric', minute: '2-digit' }).format(
      startMs,
    );
  };

  return (
    <section aria-label={t('home.nextUp.title')} className="flex flex-col gap-1">
      <h2 className="text-[12px] font-medium text-white/60">{t('home.nextUp.title')}</h2>
      {events.length === 0 ? (
        <p className="text-[12px] text-white/60">{t('home.nextUp.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {events.map((event) => {
            const title = event.title || t('home.nextUp.untitled');
            return (
              <li
                key={event.id}
                className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2"
              >
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
                >
                  <Icon name="calendar" size="sm" className="h-3.5 w-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col text-[12px]">
                  <span className="truncate font-semibold text-white/95">{title}</span>
                  <span className="truncate text-white/60">{startText(event.startMs)}</span>
                </span>
                {event.canJoin && (
                  <button
                    type="button"
                    tabIndex={tab}
                    aria-label={t('home.nextUp.joinLabel', { title })}
                    className="bg-clay hover:bg-clay-hover h-6 shrink-0 cursor-default rounded-full px-2.5 text-[11px] font-semibold text-white"
                    onClick={() => void calendar.join(event.id)}
                  >
                    {t('home.nextUp.join')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
