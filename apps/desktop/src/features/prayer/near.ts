import type { PrayerState, TimeName } from '@/lib/ipc/prayer';
import {
  dateThere,
  hm,
  instantThere,
  isElsewhere,
  minutesUntil,
  minuteThere,
  nameToday,
  PRAYERS,
} from './times';

/** The closed notch names a prayer in its last minutes before. */
export const NEAR_MINUTES = 10;

/** A time that is still to come. */
export interface Ahead {
  name: TimeName;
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
  const found = new Map<number, TimeName>();
  if (today) {
    for (const prayer of PRAYERS) {
      found.set(instantThere(date, today.times[prayer], place.zone), nameToday(prayer, state));
    }
  }
  if (next) found.set(next.at, next.name);
  return [...found]
    .filter(([at]) => at > now)
    .sort(([a], [b]) => a - b)
    .map(([at, name]) => ({ name, at, time: hm(minuteThere(at, place.zone)) + zone }));
}

export interface Near extends Ahead {
  minutes: number;
}

/** What a day of fasting counts down to now, with the minutes left: imsak or Maghrib. Null outside Ramadan. */
export function fastGoal(
  state: PrayerState | null,
  now: number,
): (Near & { tomorrow: boolean }) | null {
  if (!state?.place || !state.fast || state.fast.at <= now) return null;
  const { place, date, fast } = state;
  const zone = isElsewhere(now, place.zone) ? ` ${place.zone}` : '';
  return {
    name: fast.name,
    at: fast.at,
    time: hm(minuteThere(fast.at, place.zone)) + zone,
    minutes: minutesUntil(fast.at, now),
    tomorrow: dateThere(fast.at, place.zone) !== date,
  };
}

/** The time the closed notch names, if one is near and the person wants it there: a prayer, or what a fast waits for. */
export function nearPrayer(state: PrayerState | null, now: number): Near | null {
  if (!state?.prefs.inNotch) return null;
  const [prayer] = prayersAhead(state, now);
  const goal = fastGoal(state, now);
  // Maghrib and the end of the fast are one moment: it has one name, also in the tab and on Home.
  const first = goal && (!prayer || goal.at <= prayer.at) ? goal : prayer;
  if (!first) return null;
  const minutes = minutesUntil(first.at, now);
  const { name, at, time } = first;
  return minutes <= NEAR_MINUTES ? { name, at, time, minutes } : null;
}

/** Whether what was read is about a moment that has passed: a prayer began or its time ended, or the city has another day. */
export function isPast(state: PrayerState | null, now: number): boolean {
  if (!state?.place) return false;
  return (
    (state.next !== null && state.next.at <= now) ||
    (state.fast !== null && state.fast.at <= now) ||
    (state.ask !== null && state.ask.endsAt <= now) ||
    dateThere(now, state.place.zone) !== state.date
  );
}
