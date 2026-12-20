import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { MascotMode } from './generated/MascotMode';

export type { MascotMode };

/** The lapwing on the island (D-125): how lively it is, and when it should hold still. */
export interface MascotApi {
  get(): Promise<MascotMode>;
  set(mode: MascotMode): Promise<void>;
  /** The setting changed in Settings (the notch page hears it). Returns an unsubscribe function. */
  onChanged(callback: (mode: MascotMode) => void): Promise<() => void>;
  /** True while the screen is locked, asleep, Pewit is hidden, or Low Power Mode is on. */
  quiet(): Promise<boolean>;
  /** A short island message that an agent started or every agent finished (already translated). */
  activity(title: string, detail: string): Promise<void>;
}

export const tauriMascotApi: MascotApi = {
  get: () => invoke<MascotMode>('island_mascot_get'),
  set: (mode) => invoke<null>('island_mascot_set', { mode }).then(() => undefined),
  onChanged: (callback) =>
    listen<MascotMode>('island://mascot', (event) => callback(event.payload)),
  quiet: () => invoke<boolean>('island_mascot_quiet'),
  activity: (title, detail) =>
    invoke<null>('island_activity', { title, detail }).then(() => undefined),
};
