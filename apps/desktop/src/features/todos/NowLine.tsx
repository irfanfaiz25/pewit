import { useTranslation } from 'react-i18next';
import { Lapwing } from '@/features/mascot/Lapwing';
import { formatTime, type LocalNow } from './due';

interface NowLineProps {
  now: LocalNow;
  /** The lapwing stands on the rail (the notch, unless it is Off in Settings). */
  bird: boolean;
  /** An offer about what is above the line: the late todos. */
  offer?: { label: string; onSelect: () => void };
}

/** The line between what is late and what comes (D-148), with the time on the rail of the agenda. */
export function NowLine({ now, bird, offer }: NowLineProps) {
  const { t, i18n } = useTranslation();
  const time = formatTime(now.time, i18n.language);
  return (
    <li data-now-line="" className="flex h-8 shrink-0 items-center gap-3.5 px-2">
      <span className="sr-only">{t('home.day.now', { time })}</span>
      <span aria-hidden="true" className="figures w-[116px] shrink-0 text-right text-[12px]">
        {time}
      </span>
      <span aria-hidden="true" className="grid w-3.5 shrink-0 place-items-center">
        {bird ? (
          <span className="-mx-2">
            <Lapwing mood="idle" moment={null} loop={null} sweat={false} still size={28} />
          </span>
        ) : (
          <span className="bg-ink h-2 w-2 rounded-full" />
        )}
      </span>
      <span aria-hidden="true" className="bg-ink h-[1.5px] min-w-0 flex-1 rounded-full" />
      {offer && (
        <button
          type="button"
          onClick={offer.onSelect}
          className="text-clay-text h-6 shrink-0 text-[12px] font-semibold"
        >
          {offer.label}
        </button>
      )}
    </li>
  );
}
