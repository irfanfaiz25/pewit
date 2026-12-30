import type { TFunction } from 'i18next';
import type { PrayerAsk } from '@/lib/ipc/prayer';

/** The words of a question about a prayer, as `domain/prayer/ask.rs` says them in a notification. */
export function askWords(
  ask: PrayerAsk,
  minutes: number,
  t: TFunction,
): { title: string; detail: string } {
  const { end, time } = ask;
  const detail =
    end === 'hour'
      ? t('prayer.ask.until', { time, count: minutes })
      : t('prayer.ask.before', { end: t(`prayer.names.${end}`), time, count: minutes });
  return {
    title: t('prayer.ask.title', { name: t(`prayer.names.${ask.prayer}`) }),
    detail: ask.estimate ? `${detail}, ${t('prayer.ask.estimate')}` : detail,
  };
}
