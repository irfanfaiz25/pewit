import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { IslandKind } from './generated/IslandKind';
import type { IslandMessage } from './generated/IslandMessage';

export type { IslandKind, IslandMessage };

/** The island (D-073): short messages that grow out of the notch, queued by Rust. */
export interface IslandApi {
  /** A notice from a page, already translated (a scan copied text). */
  show(title: string, detail: string): Promise<void>;
  /** The notch page listens now; resolves with the message it should be showing, if any. */
  ready(): Promise<IslandMessage | null>;
  /** The notch page is done with a message, so the next one may come. */
  finished(id: number): Promise<void>;
  /** A message for the notch page to draw. Returns an unsubscribe function. */
  onShow(callback: (message: IslandMessage) => void): Promise<() => void>;
}

export const tauriIslandApi: IslandApi = {
  show: async (title, detail) => {
    await invoke('island_show', { title, detail });
  },
  ready: () => invoke<IslandMessage | null>('island_ready'),
  finished: async (id) => {
    await invoke('island_finished', { id });
  },
  onShow: (callback) => listen<IslandMessage>('island://show', (event) => callback(event.payload)),
};
