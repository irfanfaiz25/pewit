import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { PrayerState } from '@/lib/ipc/prayer';
import { FIELD, Line } from './parts';
import { PrayerChecks } from './PrayerChecks';
import { dayName, daysAfter, hm, toggled } from './times';
import type { PrayerView } from './usePrayer';

/** Minutes before the end, as `domain/prayer/prefs.rs` offers them. */
const WAITS = ['15', '30', '45'] as const;
/** The hours for Isya: every half hour from 20:30 to 03:00, in minutes from midnight. */
const HOURS = Array.from({ length: 14 }, (_, step) => (1230 + step * 30) % 1440);
/** How long a pause can be, as in `domain/prayer/ask.rs`. */
const PAUSE_DAYS = 15;

interface PrayerAsksProps {
  state: PrayerState;
  setPrefs: PrayerView['setPrefs'];
  pause: PrayerView['pause'];
}

/**
 * "Prayed Asr yet?" (21J, D-177): which prayers are asked about before their time ends, how long before, the hour for Isya,
 * and a pause. Nothing is asked until one is picked, and no reason is asked for a pause.
 */
export function PrayerAsks({ state, setPrefs, pause }: PrayerAsksProps) {
  const { t, i18n } = useTranslation();
  const { prefs, date, pausedUntil } = state;
  const wait = WAITS.find((one) => Number(one) === prefs.askMinutes) ?? '30';

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h4 className="text-[14px] font-medium">{t('settings.prayer.ask.label')}</h4>
        <p className="text-ink-2 text-[12px]">{t('settings.prayer.ask.hint')}</p>
      </div>
      <PrayerChecks
        label={t('settings.prayer.ask.which')}
        chosen={prefs.ask}
        onToggle={(prayer) => void setPrefs(({ ask }) => ({ ask: toggled(ask, prayer) }))}
      />
      {prefs.ask.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span aria-hidden="true" className="text-[13px]">
              {t('settings.prayer.ask.lead')}
            </span>
            <SegmentedControl
              label={t('settings.prayer.ask.lead')}
              options={WAITS}
              value={wait}
              onChange={(next) => void setPrefs({ askMinutes: Number(next) })}
              renderOption={(option) =>
                t('settings.prayer.remind.before', { count: Number(option) })
              }
            />
          </div>
          {prefs.ask.includes('isya') && (
            <Line label={t('settings.prayer.ask.isya')} hint={t('settings.prayer.ask.isyaHint')}>
              <select
                aria-label={t('settings.prayer.ask.isya')}
                className={`${FIELD} tabular-nums`}
                value={prefs.isyaUntil}
                onChange={(event) => void setPrefs({ isyaUntil: Number(event.target.value) })}
              >
                {HOURS.map((minute) => (
                  <option key={minute} value={minute}>
                    {hm(minute)}
                  </option>
                ))}
              </select>
            </Line>
          )}
          <Line
            label={
              pausedUntil
                ? t('settings.prayer.ask.paused', { date: dayName(pausedUntil, i18n.language) })
                : t('settings.prayer.ask.pause')
            }
            hint={t('settings.prayer.ask.pauseHint')}
          >
            {pausedUntil ? (
              <button
                type="button"
                className={`${FIELD} font-medium`}
                onClick={() => void pause(null)}
              >
                {t('settings.prayer.ask.resume')}
              </button>
            ) : (
              <select
                aria-label={t('settings.prayer.ask.pauseUntil')}
                className={FIELD}
                value=""
                disabled={!date}
                onChange={(event) => void pause(event.target.value)}
              >
                <option value="" disabled>
                  {t('settings.prayer.ask.pauseUntil')}
                </option>
                {date &&
                  Array.from({ length: PAUSE_DAYS }, (_, index) => {
                    const day = daysAfter(date, index + 1);
                    return (
                      <option key={day} value={day}>
                        {dayName(day, i18n.language)}
                      </option>
                    );
                  })}
              </select>
            )}
          </Line>
        </>
      )}
    </div>
  );
}
