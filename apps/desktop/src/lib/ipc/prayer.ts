import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { PrayerPlace } from './generated/PrayerPlace';
import type { PrayerPrefs } from './generated/PrayerPrefs';
import type { PrayerState } from './generated/PrayerState';

export type { NextPrayer } from './generated/NextPrayer';
export type { Prayer } from './generated/Prayer';
export type { PrayerDay } from './generated/PrayerDay';
export type { PrayerPlace } from './generated/PrayerPlace';
export type { PrayerPrefs } from './generated/PrayerPrefs';
export type { PrayerProblem } from './generated/PrayerProblem';
export type { PrayerState } from './generated/PrayerState';
export type { PrayerTimes } from './generated/PrayerTimes';
export type { PrayerZone } from './generated/PrayerZone';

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
  onChanged(callback: () => void): Promise<UnlistenFn>;
}

export const tauriPrayerApi: PrayerApi = {
  get: () => invoke('prayer_get'),
  set: (prefs) => invoke('prayer_set', { prefs }),
  places: () => invoke('prayer_places'),
  update: () => invoke('prayer_update'),
  retry: () => invoke('prayer_retry'),
  onChanged: (callback) => listen('prayer:changed', () => callback()),
};
