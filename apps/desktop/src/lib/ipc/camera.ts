import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { CameraAccess } from './generated/CameraAccess';

export type { CameraAccess } from './generated/CameraAccess';

/**
 * The mirror's camera, the part macOS decides (20F, D-170). The picture is not here: the page draws it itself
 * (`features/mirror/webcam.ts`) and it never leaves the page.
 */
export interface CameraApi {
  /** The permission as it is; asks nothing. */
  access(): Promise<CameraAccess>;
  /** Lets macOS ask (only the first time) and waits for the answer. */
  ask(): Promise<CameraAccess>;
  openSettings(): Promise<void>;
  /** Nobody can see the screen any more (a lock, a sleep, dark displays). The camera is off already. */
  onStop(callback: () => void): Promise<UnlistenFn>;
}

export const tauriCameraApi: CameraApi = {
  access: () => invoke('camera_access'),
  ask: () => invoke('camera_ask'),
  openSettings: async () => {
    await invoke('open_camera_settings');
  },
  onStop: (callback) => listen('camera://stop', () => callback()),
};
