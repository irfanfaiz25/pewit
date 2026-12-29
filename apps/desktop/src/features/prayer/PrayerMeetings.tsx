import { useTranslation } from 'react-i18next';
import type { PrayerPrefs } from '@/lib/ipc/prayer';
import { PrayerChecks } from './PrayerChecks';
import { toggled } from './times';
import type { PrayerView } from './usePrayer';

interface PrayerMeetingsProps {
  prefs: PrayerPrefs;
  setPrefs: PrayerView['setPrefs'];
}

/** A meeting over a prayer (21K, D-178): which prayers are looked for in meetings. Shown only while the calendar is on. */
export function PrayerMeetings({ prefs, setPrefs }: PrayerMeetingsProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h4 className="text-[14px] font-medium">{t('settings.prayer.meetings.label')}</h4>
        <p className="text-ink-2 text-[12px]">{t('settings.prayer.meetings.hint')}</p>
      </div>
      <PrayerChecks
        label={t('settings.prayer.meetings.which')}
        chosen={prefs.meetings}
        onToggle={(prayer) =>
          void setPrefs(({ meetings }) => ({ meetings: toggled(meetings, prayer) }))
        }
      />
    </div>
  );
}
