import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import type { PrayerState } from '@/lib/ipc/prayer';
import { Choice, FIELD, Line } from './parts';
import { RamadanAsk } from './RamadanAsk';
import { dayName, daysAfter } from './times';
import type { PrayerView } from './usePrayer';

/** Minutes before imsak, as `domain/prayer/prefs.rs` offers them; 0 is no reminder. */
const WAITS = ['0', '10', '30', '60'] as const;
/** A month has 29 or 30 days. */
const LENGTHS = [29, 30] as const;

interface PrayerRamadanProps {
  state: PrayerState;
  setPrefs: PrayerView['setPrefs'];
  setRamadan: PrayerView['setRamadan'];
}

/**
 * Ramadan (22I, D-205): the switch, the first and last day while it is near, and the two reminders of a day of fasting. When it
 * begins is asked, never assumed.
 */
export function PrayerRamadan({ state, setPrefs, setRamadan }: PrayerRamadanProps) {
  const { t, i18n } = useTranslation();
  const { prefs, ramadan } = state;
  const wait = WAITS.find((one) => Number(one) === prefs.imsakMinutes) ?? '0';
  const day = (date: string) => dayName(date, i18n.language);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h4 className="text-[14px] font-medium">{t('settings.prayer.ramadan.label')}</h4>
          <p className="text-ink-2 text-[12px]">{t('settings.prayer.ramadan.hint')}</p>
        </div>
        <Switch
          label={t('settings.prayer.ramadan.label')}
          checked={prefs.ramadan}
          onChange={(next) => void setPrefs({ ramadan: next })}
        />
      </div>
      {prefs.ramadan && (
        <>
          <RamadanAsk state={state} focusable onAnswer={setRamadan} />
          {ramadan && !ramadan.open && (
            <>
              <Line label={t('settings.prayer.ramadan.first')}>
                <select
                  aria-label={t('settings.prayer.ramadan.first')}
                  className={FIELD}
                  value={ramadan.first}
                  onChange={(event) => void setRamadan(event.target.value)}
                >
                  {ramadan.offered.map((date) => (
                    <option key={date} value={date}>
                      {day(date)}
                    </option>
                  ))}
                </select>
              </Line>
              <Line label={t('settings.prayer.ramadan.last')}>
                <select
                  aria-label={t('settings.prayer.ramadan.last')}
                  className={FIELD}
                  value={ramadan.days}
                  onChange={(event) => void setRamadan(ramadan.first, Number(event.target.value))}
                >
                  {LENGTHS.map((days) => (
                    <option key={days} value={days}>
                      {day(daysAfter(ramadan.first, days - 1))}
                    </option>
                  ))}
                </select>
              </Line>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span aria-hidden="true" className="text-[13px]">
              {t('settings.prayer.ramadan.imsak')}
            </span>
            <SegmentedControl
              label={t('settings.prayer.ramadan.imsak')}
              options={WAITS}
              value={wait}
              onChange={(next) => void setPrefs({ imsakMinutes: Number(next) })}
              renderOption={(option) =>
                option === '0'
                  ? t('settings.prayer.ramadan.off')
                  : t('settings.prayer.remind.before', { count: Number(option) })
              }
            />
          </div>
          <Choice
            label={t('settings.prayer.ramadan.iftar')}
            hint={t('settings.prayer.ramadan.iftarHint')}
            checked={prefs.iftar}
            onChange={(iftar) => void setPrefs({ iftar })}
          />
        </>
      )}
    </div>
  );
}
