import { invoke } from '@tauri-apps/api/core';
import { asAddress } from './findings';
import type { ZoomShown } from './generated/ZoomShown';

export type { ZoomShown };

/** What the viewer of a finding's pictures needs (D-203). It only knows the pictures it was opened with. */
export interface ZoomApi {
  shown(): Promise<ZoomShown>;
  /** The picture at this place, with its marks, as a `data:` address. */
  picture(at: number): Promise<string>;
  /** Closes it at the picture that is on show. `back`: the keyboard goes back to where it was opened from. */
  close(at: number, back: boolean): Promise<void>;
}

export const tauriZoomApi: ZoomApi = {
  shown: () => invoke<ZoomShown>('zoom_shown'),
  picture: async (at) => asAddress(await invoke<ArrayBuffer>('zoom_picture', { at })),
  close: async (at, back) => {
    await invoke('zoom_close', { at, back });
  },
};
