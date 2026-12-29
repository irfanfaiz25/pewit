import type { Prayer, PrayerState } from '@/lib/ipc/prayer';
import {
  dateThere,
  hm,
  instantThere,
  isElsewhere,
  minutesUntil,
  minuteThere,
  PRAYERS,
} from './times';

/** The closed notch names a prayer in its last minutes before. */
export const NEAR_MINUTES = 10;

/** A prayer that begins later today, wherever that is. */
export interface Ahead {
  prayer: Prayer;
  /** The instant it begins (ms). */
  at: number;
  /** Its time where the city is; with the zone when this Mac shows another one. */
  time: string;
}

/** The prayers that are still to come, as far as they are known: the rest of the city's day, and the first of its next. */
export function prayersAhead(state: PrayerState | null, now: number): Ahead[] {
  if (!state?.place || !state.date) return [];
  const { place, date, today, next } = state;
  const zone = isElsewhere(now, place.zone) ? ` ${place.zone}` : '';
  const found = new Map<number, Prayer>();
  if (today) {
    for (const prayer of PRAYERS) {
      found.set(instantThere(date, today.times[prayer], place.zone), prayer);
    }
  }
  if (next) found.set(next.at, next.prayer);
  return [...found]
    .filter(([at]) => at > now)
    .sort(([a], [b]) => a - b)
    .map(([at, prayer]) => ({ prayer, at, time: hm(minuteThere(at, place.zone)) + zone }));
}

export interface Near extends Ahead {
  minutes: number;
}

/** The prayer the closed notch names, if one is near and the person wants it there. */
export function nearPrayer(state: PrayerState | null, now: number): Near | null {
  if (!state?.prefs.inNotch) return null;
  const [first] = prayersAhead(state, now);
  if (!first) return null;
  const minutes = minutesUntil(first.at, now);
  return minutes <= NEAR_MINUTES ? { ...first, minutes } : null;
}

/** Whether what was read is about a moment that has passed: a prayer began or its time ended, or the city has another day. */
export function isPast(state: PrayerState | null, now: number): boolean {
  if (!state?.place) return false;
  return (
    (state.next !== null && state.next.at <= now) ||
    (state.ask !== null && state.ask.endsAt <= now) ||
    dateThere(now, state.place.zone) !== state.date
  );
}
