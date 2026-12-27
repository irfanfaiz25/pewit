import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import type { Prayer, PrayerPrefs } from '@/lib/ipc/prayer';
import { PRAYERS } from './times';
import type { PrayerView } from './usePrayer';

/** Minutes before a prayer, as `domain/prayer/prefs.rs` offers them; 0 is at its time. */
const LEADS = ['0', '5', '10', '15', '30'] as const;

interface PrayerRemindersProps {
  prefs: PrayerPrefs;
  setPrefs: PrayerView['setPrefs'];
}

/**
 * Where prayers show besides their tab (Phase 20E, D-169): which of them remind and when, Home, and the closed notch. No prayer
 * reminds until it is picked.
 */
export function PrayerReminders({ prefs, setPrefs }: PrayerRemindersProps) {
  const { t } = useTranslation();
  const lead = LEADS.find((one) => Number(one) === prefs.leadMinutes) ?? '10';
  const toggle = (prayer: Prayer) =>
    void setPrefs(({ remind }) => ({
      remind: PRAYERS.filter((one) => (one === prayer) !== remind.includes(one)),
    }));

  return (
    <>
      <div className="flex flex-col gap-3">
        <div>
          <h4 className="text-[14px] font-medium">{t('settings.prayer.remind.label')}</h4>
          <p className="text-ink-2 text-[12px]">{t('settings.prayer.remind.hint')}</p>
        </div>
        <div
          role="group"
          aria-label={t('settings.prayer.remind.which')}
          className="flex flex-wrap gap-x-5 gap-y-2"
        >
          {PRAYERS.map((prayer) => {
            const name = t(`prayer.names.${prayer}`);
            return (
              <label key={prayer} className="flex items-center gap-2 text-[13px]">
                <Checkbox
                  label={name}
                  checked={prefs.remind.includes(prayer)}
                  onChange={() => toggle(prayer)}
                />
                <span aria-hidden="true">{name}</span>
              </label>
            );
          })}
        </div>
        {prefs.remind.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span aria-hidden="true" className="text-[13px]">
              {t('settings.prayer.remind.lead')}
            </span>
            <SegmentedControl
              label={t('settings.prayer.remind.lead')}
              options={LEADS}
              value={lead}
              onChange={(next) => void setPrefs({ leadMinutes: Number(next) })}
              renderOption={(option) =>
                option === '0'
                  ? t('settings.prayer.remind.atTimeOption')
                  : t('settings.prayer.remind.before', { count: Number(option) })
              }
            />
          </div>
        )}
      </div>
      {prefs.remind.length > 0 && lead !== '0' && (
        <Choice
          label={t('settings.prayer.remind.atTime')}
          hint={t('settings.prayer.remind.atTimeHint')}
          checked={prefs.atTime}
          onChange={(atTime) => void setPrefs({ atTime })}
        />
      )}
      <Choice
        label={t('settings.prayer.remind.home')}
        hint={t('settings.prayer.remind.homeHint')}
        checked={prefs.onHome}
        onChange={(onHome) => void setPrefs({ onHome })}
      />
      <Choice
        label={t('settings.prayer.remind.notch')}
        hint={t('settings.prayer.remind.notchHint')}
        checked={prefs.inNotch}
        onChange={(inNotch) => void setPrefs({ inNotch })}
      />
    </>
  );
}

function Choice({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <h4 className="text-[14px] font-medium">{label}</h4>
        <p className="text-ink-2 text-[12px]">{hint}</p>
      </div>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
}
