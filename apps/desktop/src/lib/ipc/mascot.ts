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
  /** Settings asks the notch to play every motion once ("Show me"). */
  preview(): Promise<void>;
  /** The notch hears that request. Returns an unsubscribe function. */
  onPreview(callback: () => void): Promise<() => void>;
  /** A short island message that an agent started or every agent finished (already translated). */
  activity(
    tone: 'started' | 'finished',
    title: string,
    detail: string,
    agent: string | null,
  ): Promise<void>;
}

export const tauriMascotApi: MascotApi = {
  get: () => invoke<MascotMode>('island_mascot_get'),
  set: (mode) => invoke<null>('island_mascot_set', { mode }).then(() => undefined),
  onChanged: (callback) =>
    listen<MascotMode>('island://mascot', (event) => callback(event.payload)),
  quiet: () => invoke<boolean>('island_mascot_quiet'),
  preview: () => invoke<null>('island_mascot_preview').then(() => undefined),
  onPreview: (callback) => listen<null>('island://mascot-preview', () => callback()),
  activity: (tone, title, detail, agent) =>
    invoke<null>('island_activity', { finished: tone === 'finished', title, detail, agent }).then(
      () => undefined,
    ),
};
