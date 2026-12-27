import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface SettingsWindowApi {
  /** Opens the Settings window, or brings it to the front when it is already open. */
  /** With a section, shows that one. */
  open(section?: string): Promise<void>;
  /** The open window is asked to show a section. */
  onSection(callback: (section: string) => void): Promise<UnlistenFn>;
}

export const tauriSettingsWindowApi: SettingsWindowApi = {
  open: (section) => (section ? invoke('settings_open', { section }) : invoke('settings_open')),
  onSection: (callback) => listen<string>('settings://section', (event) => callback(event.payload)),
};
