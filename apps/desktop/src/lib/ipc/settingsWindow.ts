import { invoke } from '@tauri-apps/api/core';

export interface SettingsWindowApi {
  /** Opens the Settings window, or brings it to the front when it is already open. */
  open(): Promise<void>;
}

export const tauriSettingsWindowApi: SettingsWindowApi = {
  open: () => invoke('settings_open'),
};
