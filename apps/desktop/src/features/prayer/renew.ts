import type { TFunction } from 'i18next';
import type { IslandMessage } from '@/lib/ipc/island';
import { minutesUntil } from './times';

/** A prayer that began longer ago than this (ms) is not news any more, as in `domain/prayer/remind.rs`. */
const LATE = 10 * 60_000;

/**
 * A message about a prayer that waited for the panel to close, in the words that are true now: fewer minutes, or that it has
 * begun. Null when it began too long ago.
 */
export function renewPrayer(
  message: IslandMessage,
  now: number,
  t: TFunction,
): IslandMessage | null {
  if (!message.prayer) return message;
  const { prayer, at } = message.prayer;
  if (now - at > LATE) return null;
  const name = t(`prayer.names.${prayer}`);
  const count = minutesUntil(at, now);
  const title =
    count > 0 ? t('island.prayer.near', { name, count }) : t('island.prayer.begun', { name });
  return { ...message, title };
}
