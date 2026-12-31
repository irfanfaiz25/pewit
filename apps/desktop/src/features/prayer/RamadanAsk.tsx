import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { PillButton } from '@/components/ui/PillButton';
import type { PrayerState } from '@/lib/ipc/prayer';
import { dayName, daysAfter } from './times';
import type { PrayerView } from './usePrayer';

interface RamadanAskProps {
  state: PrayerState;
  focusable: boolean;
  onAnswer: PrayerView['setRamadan'];
}

/**
 * "Ramadan starts on Monday, February 8?" (22I, D-205), in one line: in the tab, on Home and in Settings until it is answered.
 * The day is from the calendar of macOS; who decides may choose the next one.
 */
export function RamadanAsk({ state: { ramadan, date }, focusable, onAnswer }: RamadanAskProps) {
  const { t, i18n } = useTranslation();
  if (!ramadan?.open || !date) return null;
  const { first } = ramadan;
  const tab = focusable ? 0 : -1;
  return (
    <div
      role="group"
      aria-label={t('prayer.ramadan.label')}
      className="bg-card flex min-h-11 w-full shrink-0 flex-wrap items-center gap-2.5 rounded-xl px-3.5 py-2 text-[13px]"
    >
      <Icon name="moon" className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1 font-medium">
        {t(first > date ? 'prayer.ramadan.starts' : 'prayer.ramadan.started', {
          date: dayName(first, i18n.language),
        })}
      </p>
      <span className="flex shrink-0 gap-2">
        <PillButton size="sm" tabIndex={tab} onClick={() => void onAnswer(daysAfter(first, 1))}>
          {t('prayer.ramadan.later')}
        </PillButton>
        <PillButton size="sm" tone="ember" tabIndex={tab} onClick={() => void onAnswer(first)}>
          {t('prayer.ramadan.yes')}
        </PillButton>
      </span>
    </div>
  );
}
