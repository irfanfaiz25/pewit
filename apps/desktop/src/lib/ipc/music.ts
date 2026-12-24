import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { MusicAction } from './generated/MusicAction';
import type { MusicPrefs } from './generated/MusicPrefs';
import type { MusicState } from './generated/MusicState';
import type { MusicStyle } from './generated/MusicStyle';

export type { MusicAction, MusicPrefs, MusicState, MusicStyle };
export type { MusicStatus } from './generated/MusicStatus';
export type { Track } from './generated/Track';

/** The looks of the music module, the default first (D-143). */
export const MUSIC_STYLES: readonly MusicStyle[] = ['aura', 'sticker', 'tape'];

/** What plays on this Mac (D-143). Rust reads it and keeps it; the page only draws it. */
export interface MusicApi {
  get(): Promise<MusicState>;
  /** Settings only: turns the module on or off and picks its look. */
  set(prefs: MusicPrefs): Promise<MusicState>;
  /** The artwork named by a track's `artId`, as a `data:` address; null when another track plays by now. */
  art(id: string): Promise<string | null>;
  /** Presses a button of the player; false when it did not take it. */
  act(action: MusicAction): Promise<boolean>;
  /** Anything changed. Returns an unsubscribe function. */
  onChanged(callback: (state: MusicState) => void): Promise<() => void>;
}

export const tauriMusicApi: MusicApi = {
  get: () => invoke<MusicState>('music_get'),
  set: (prefs) => invoke<MusicState>('music_set', { prefs }),
  art: (id) => invoke<string | null>('music_art', { id }),
  act: (action) => invoke<boolean>('music_act', { action }),
  onChanged: (callback) =>
    listen<MusicState>('music://changed', (event) => callback(event.payload)),
};
