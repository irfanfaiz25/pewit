import { invoke } from '@tauri-apps/api/core';

export interface ToastApi {
  /** A small notice at the top right of the screen (the native side cuts long texts to a line). */
  show(title: string, detail: string): Promise<void>;
}

export const tauriToastApi: ToastApi = {
  show: async (title, detail) => {
    await invoke('toast_show', { title, detail });
  },
};
