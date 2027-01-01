import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import type { PrayerApi, PrayerPlace, PrayerState } from '@/lib/ipc/prayer';
import { CityPicker } from './CityPicker';
import { PrayerAsks } from './PrayerAsks';
import { PrayerMeetings } from './PrayerMeetings';
import { PrayerRamadan } from './PrayerRamadan';
import { PrayerReminders } from './PrayerReminders';
import type { PrayerView } from './usePrayer';

interface PrayerSectionProps {
  prayer: PrayerView;
  api: Pick<PrayerApi, 'places'>;
  /** The calendar is on and may be read, so meetings can be looked at. */
  hasCalendar?: boolean;
}

const BUTTON =
  'border-line bg-raised h-7 shrink-0 rounded-md border px-3 text-[12px] font-medium disabled:opacity-50';

/**
 * Settings → Prayer times (Phase 20D, D-169): the switch, off by default, what is sent and to whom, the city, how far the
 * times reach, and what went wrong.
 */
export function PrayerSection({ prayer, api, hasCalendar = false }: PrayerSectionProps) {
  const { t } = useTranslation();
  const { state, failed, setPrefs, pause, setRamadan } = prayer;
  const enabled = state?.prefs.enabled ?? false;
  const [places, setPlaces] = useState<readonly PrayerPlace[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    void api
      .places()
      .then((list) => !gone && setPlaces(list))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [api, enabled]);

  return (
    <section aria-labelledby="prayer-title" className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="prayer-title" className="text-[14px] font-medium">
            {t('settings.prayer.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.prayer.hint')}</p>
        </div>
        <Switch
          label={t('settings.prayer.switch')}
          checked={enabled}
          disabled={!state}
          onChange={(next) => void setPrefs({ enabled: next })}
        />
      </div>
      <p className="text-ink-2 text-[12px]">{t('settings.prayer.privacy')}</p>
      {state && enabled && (
        <>
          <CityPicker
            places={places}
            value={state.pending ?? state.place}
            onChange={(place) => void setPrefs({ placeId: place.id })}
          />
          {state.place && <Stored prayer={prayer} state={state} place={state.place} />}
          {state.place && <PrayerReminders prefs={state.prefs} setPrefs={setPrefs} />}
          {state.place && <PrayerAsks state={state} setPrefs={setPrefs} pause={pause} />}
          {state.place && (
            <PrayerRamadan state={state} setPrefs={setPrefs} setRamadan={setRamadan} />
          )}
          {state.place && hasCalendar && <PrayerMeetings prefs={state.prefs} setPrefs={setPrefs} />}
        </>
      )}
      {failed && (
        <p role="alert" className="text-warning text-[12px]">
          {t('settings.prayer.failed')}
        </p>
      )}
    </section>
  );
}

/** What is on this Mac, and what to do about it. */
function Stored({
  prayer,
  state,
  place,
}: {
  prayer: PrayerView;
  state: PrayerState;
  place: PrayerPlace;
}) {
  const { t, i18n } = useTranslation();
  const { storedUntil, updatedAt, downloading, problem, pending } = state;
  const date = (at: Date) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(at);
  return (
    <div className="bg-sunken flex items-center justify-between gap-3 rounded-lg p-3">
      <div className="flex min-w-0 flex-col gap-1 text-[12px]">
        <p role="status">
          {downloading
            ? t('settings.prayer.downloading', { place: (pending ?? place).name })
            : problem
              ? t(`prayer.problem.${problem}`)
              : storedUntil
                ? t('settings.prayer.ready')
                : t('prayer.notYet')}
        </p>
        {pending && (
          <p className="text-ink-2">{t('settings.prayer.pending', { place: place.name })}</p>
        )}
        {storedUntil && (
          <p className="text-ink-2">
            {t('settings.prayer.until', { date: date(new Date(`${storedUntil}T12:00`)) })}
            {updatedAt !== null &&
              ` ${t('settings.prayer.updated', { date: date(new Date(updatedAt)) })}`}
          </p>
        )}
      </div>
      {problem || !storedUntil ? (
        <button
          type="button"
          disabled={downloading}
          onClick={() => void prayer.retry()}
          className={BUTTON}
        >
          {t('prayer.retry')}
        </button>
      ) : (
        <button
          type="button"
          disabled={downloading}
          onClick={() => void prayer.update()}
          className={BUTTON}
        >
          {t('settings.prayer.update')}
        </button>
      )}
    </div>
  );
}
