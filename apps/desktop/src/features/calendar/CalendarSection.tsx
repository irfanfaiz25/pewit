import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import type { Calendar } from './useCalendar';

interface CalendarSectionProps {
  calendar: Calendar;
}

/**
 * Settings → Calendar (17E, D-121): the switch for "Next up". Off by default; turning it on is when macOS asks for the
 * Calendars permission. Says what is read and kept, and what to do when the permission was refused.
 */
export function CalendarSection({ calendar }: CalendarSectionProps) {
  const { t } = useTranslation();
  const { state, busy, failed } = calendar;
  const refused = state !== null && !state.enabled && state.access !== 'not_determined';

  return (
    <section aria-labelledby="calendar-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="calendar-title" className="text-[14px] font-medium">
            {t('settings.calendar.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.calendar.hint')}</p>
        </div>
        <Switch
          label={t('settings.calendar.switch')}
          checked={state?.enabled === true}
          disabled={state === null || busy}
          onChange={(next) => void calendar.setEnabled(next)}
        />
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.calendar.privacy')}</p>
      {refused && (
        <p role="status" className="text-[12px]">
          {state?.access === 'restricted'
            ? t('settings.calendar.restricted')
            : t('settings.calendar.denied')}
        </p>
      )}
      {failed && (
        <p role="status" className="text-[12px]">
          {t('settings.calendar.failed')}
        </p>
      )}
    </section>
  );
}
