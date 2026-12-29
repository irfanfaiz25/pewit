import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import type { Prayer } from '@/lib/ipc/prayer';
import { PRAYERS } from './times';

interface PrayerChecksProps {
  label: string;
  chosen: readonly Prayer[];
  onToggle: (prayer: Prayer) => void;
}

/** A checkbox for each of the five prayers. */
export function PrayerChecks({ label, chosen, onToggle }: PrayerChecksProps) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-5 gap-y-2">
      {PRAYERS.map((prayer) => {
        const name = t(`prayer.names.${prayer}`);
        return (
          <label key={prayer} className="flex items-center gap-2 text-[13px]">
            <Checkbox
              label={name}
              checked={chosen.includes(prayer)}
              onChange={() => onToggle(prayer)}
            />
            <span aria-hidden="true">{name}</span>
          </label>
        );
      })}
    </div>
  );
}
