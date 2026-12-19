import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** "Show status in the closed notch" (D-107): on unless the person turned it off. */
export interface IslandStatusApi {
  get(): Promise<boolean>;
  set(enabled: boolean): Promise<void>;
  /** The setting changed in Settings (the notch page hears it). Returns an unsubscribe function. */
  onChanged(callback: (enabled: boolean) => void): Promise<() => void>;
}

export const tauriIslandStatusApi: IslandStatusApi = {
  get: () => invoke<boolean>('island_status_get'),
  set: (enabled) => invoke<null>('island_status_set', { enabled }).then(() => undefined),
  onChanged: (callback) => listen<boolean>('island://status', (event) => callback(event.payload)),
};
