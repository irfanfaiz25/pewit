import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { Prayer } from './generated/Prayer';
import type { PrayerPlace } from './generated/PrayerPlace';
import type { PrayerPrefs } from './generated/PrayerPrefs';
import type { PrayerState } from './generated/PrayerState';

export type { AskEnd } from './generated/AskEnd';
export type { FastGoal } from './generated/FastGoal';
export type { NextPrayer } from './generated/NextPrayer';
export type { Prayer } from './generated/Prayer';
export type { PrayerAsk } from './generated/PrayerAsk';
export type { PrayerDay } from './generated/PrayerDay';
export type { PrayerPlace } from './generated/PrayerPlace';
export type { PrayerPrefs } from './generated/PrayerPrefs';
export type { PrayerProblem } from './generated/PrayerProblem';
export type { PrayerRamadan } from './generated/PrayerRamadan';
export type { PrayerState } from './generated/PrayerState';
export type { PrayerTimes } from './generated/PrayerTimes';
export type { PrayerZone } from './generated/PrayerZone';
export type { TimeName } from './generated/TimeName';

/**
 * Prayer times (Phase 20, D-168): the official times of the chosen city, downloaded for a year. Off until the person turns them
 * on and picks a city; before that nothing is asked for. Times are minutes from midnight on the clock of the city.
 */
export interface PrayerApi {
  get(): Promise<PrayerState>;
  /** Saves the choice. A city that is not in the list is refused. */
  set(prefs: PrayerPrefs): Promise<PrayerState>;
  /** Every city there is to pick. The list is in the app, so nothing is sent. */
  places(): Promise<PrayerPlace[]>;
  /** Asks for this year and the next again; a year is replaced only when all of it is right. */
  update(): Promise<PrayerState>;
  /** Another try after a failure. */
  retry(): Promise<PrayerState>;
  /** Marks the prayer that is on now as prayed, or takes that back. Any other one is left as it is. */
  mark(prayer: Prayer, done: boolean): Promise<PrayerState>;
  /** Asks again in ten minutes. */
  later(prayer: Prayer): Promise<void>;
  /** Rests the questions until a day (`YYYY-MM-DD`), or goes on now with null. */
  pause(until: string | null): Promise<PrayerState>;
  /** Says when Ramadan begins (`YYYY-MM-DD`, near the day of the calendar) and its days: 29, 30, or null for what fits. */
  ramadan(first: string, days: number | null): Promise<PrayerState>;
  onChanged(callback: () => void): Promise<UnlistenFn>;
}

export const tauriPrayerApi: PrayerApi = {
  get: () => invoke('prayer_get'),
  set: (prefs) => invoke('prayer_set', { prefs }),
  places: () => invoke('prayer_places'),
  update: () => invoke('prayer_update'),
  retry: () => invoke('prayer_retry'),
  mark: (prayer, done) => invoke('prayer_mark', { prayer, done }),
  later: async (prayer) => {
    await invoke('prayer_later', { prayer });
  },
  pause: (until) => invoke('prayer_pause', { until }),
  ramadan: (first, days) => invoke('prayer_ramadan', { first, days }),
  onChanged: (callback) => listen('prayer:changed', () => callback()),
};
