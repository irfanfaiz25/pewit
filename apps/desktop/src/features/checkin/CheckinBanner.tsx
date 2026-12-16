import { useTranslation } from 'react-i18next';
import type { CheckinsState } from './useCheckins';

interface CheckinBannerProps {
  checkins: CheckinsState;
  onOpen: () => void;
}

/** A line at the top of a panel when a check-in draft waits (the notification can not open it). */
export function CheckinBanner({ checkins, onOpen }: CheckinBannerProps) {
  const { t } = useTranslation();
  const first = checkins.pending[0];
  if (!first) return null;
  return (
    <div
      role="status"
      className="bg-sunken text-ink-2 mb-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
    >
      <span className="truncate">
        {checkins.pending.length === 1
          ? t('checkin.ready', { name: first.templateName })
          : t('checkin.readyMany', { count: checkins.pending.length })}
      </span>
      <button type="button" onClick={onOpen} className="text-clay-text ml-3 shrink-0 font-semibold">
        {t('checkin.open')}
      </button>
    </div>
  );
}
