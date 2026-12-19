import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** "Swipe to open and close" (D-111): on unless the person turned it off. */
export interface NotchSwipeApi {
  get(): Promise<boolean>;
  set(enabled: boolean): Promise<void>;
  /** The setting changed in Settings (the notch page hears it). Returns an unsubscribe function. */
  onChanged(callback: (enabled: boolean) => void): Promise<() => void>;
}

export const tauriNotchSwipeApi: NotchSwipeApi = {
  get: () => invoke<boolean>('notch_swipe_get'),
  set: (enabled) => invoke<null>('notch_swipe_set', { enabled }).then(() => undefined),
  onChanged: (callback) => listen<boolean>('notch://swipe', (event) => callback(event.payload)),
};
