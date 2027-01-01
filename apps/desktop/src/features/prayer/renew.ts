import type { TFunction } from 'i18next';
import type { Calendar } from '@/features/calendar/useCalendar';
import type { IslandMessage } from '@/lib/ipc/island';
import type { PrayerState } from '@/lib/ipc/prayer';
import { askWords } from './ask';
import { minutesUntil } from './times';

/** A prayer that began longer ago than this (ms) is not news any more, as in `domain/prayer/remind.rs`. */
const LATE = 10 * 60_000;
/** "Later" asks after 10 minutes, and never in the last 5, as in `domain/prayer/ask.rs`. */
const AGAIN = 15 * 60_000;
const MINUTE = 60_000;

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
  const { name: key, at } = message.prayer;
  // Once it is imsak there is nothing left to say about it.
  if (now - at > (key === 'imsak' ? 0 : LATE)) return null;
  if (key === 'iftar') return { ...message, title: t('island.prayer.iftar') };
  const name = t(`prayer.names.${key}`);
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
    later: later && ask.endsAt - (now - (now % MINUTE)) >= AGAIN,
  };
}

/** The question about when Ramadan begins. Null when it was answered meanwhile, or turned off. */
export function renewRamadan(
  message: IslandMessage,
  state: PrayerState | null,
): IslandMessage | null {
  return state === null || state.ramadan?.open ? message : null;
}

/** Rust sends no more events than this, as in `domain/calendar.rs`: one that is not among them may still be there. */
const MOST_EVENTS = 3;

/**
 * The same for a meeting over a prayer. Null when it has started, and when the calendar says something else by now: it was moved
 * (its id holds its start), deleted, or ends before a prayer it names.
 */
export function renewMeeting(
  message: IslandMessage,
  events: Calendar['events'],
  now: number,
): IslandMessage | null {
  const { meeting } = message;
  if (!meeting) return message;
  if (meeting.startsAt <= now) return null;
  const found = events.find((event) => event.id === meeting.id);
  if (!found) return events.length < MOST_EVENTS ? null : message;
  return found.endMs > meeting.lastAt ? message : null;
}
