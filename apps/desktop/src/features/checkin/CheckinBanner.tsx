import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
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
    <ActionLine className="mb-2" actions={[{ label: t('checkin.open'), onSelect: onOpen }]}>
      {checkins.pending.length === 1
        ? t('checkin.ready', { name: first.templateName })
        : t('checkin.readyMany', { count: checkins.pending.length })}
    </ActionLine>
  );
}
