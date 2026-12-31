import { invoke } from '@tauri-apps/api/core';
import { asAddress } from './findings';
import type { ZoomShown } from './generated/ZoomShown';
import type { ZoomStep } from './generated/ZoomStep';

export type { ZoomShown, ZoomStep };

/** What the viewer of a finding's pictures needs (D-203). It only knows the pictures it was opened with. */
export interface ZoomApi {
  shown(): Promise<ZoomShown>;
  /** The picture at this place as a `data:` address: with its marks, or without them when it can be drawn on. */
  picture(at: number): Promise<string>;
  /** Passes on what was done to the marks of the picture at this place. Its card keeps them. */
  draw(at: number, step: ZoomStep): Promise<void>;
  /** Closes it at the picture that is on show. `back`: the keyboard goes back to where it was opened from. */
  close(at: number, back: boolean): Promise<void>;
}

export const tauriZoomApi: ZoomApi = {
  shown: () => invoke<ZoomShown>('zoom_shown'),
  picture: async (at) => asAddress(await invoke<ArrayBuffer>('zoom_picture', { at })),
  draw: async (at, step) => {
    await invoke('zoom_draw', { at, step });
  },
  close: async (at, back) => {
    await invoke('zoom_close', { at, back });
  },
};
