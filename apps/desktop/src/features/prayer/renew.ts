import type { TFunction } from 'i18next';
import type { IslandMessage } from '@/lib/ipc/island';
import type { PrayerState } from '@/lib/ipc/prayer';
import { askWords } from './ask';
import { minutesUntil } from './times';

/** A prayer that began longer ago than this (ms) is not news any more, as in `domain/prayer/remind.rs`. */
const LATE = 10 * 60_000;
/** "Later" asks after 10 minutes, and never in the last 5, as in `domain/prayer/ask.rs`. */
const AGAIN = 15 * 60_000;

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

/** The same for a question about a prayer. Null when it was answered meanwhile, or its time is over. */
export function renewAsk(
  message: IslandMessage,
  state: PrayerState | null,
  now: number,
  t: TFunction,
): IslandMessage | null {
  const { ask, later } = message;
  if (!ask) return message;
  const answered = state !== null && (state.prayed || state.ask?.prayer !== ask.prayer);
  if (answered || ask.endsAt <= now) return null;
  return {
    ...message,
    ...askWords(ask, minutesUntil(ask.endsAt, now), t),
    later: later && ask.endsAt - now >= AGAIN,
  };
}
