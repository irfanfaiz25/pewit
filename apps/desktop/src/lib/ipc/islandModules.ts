import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { IslandModules } from './generated/IslandModules';

export type { IslandModules } from './generated/IslandModules';

/** Every tab, in the built-in order: what the panel shows until the person changes it (D-116). */
export const DEFAULT_MODULES: IslandModules = { order: [], hidden: [] };

/** Which tabs the panel shows, and in what order. */
export interface IslandModulesApi {
  get(): Promise<IslandModules>;
  /** Saves the choice; resolves with what was kept (Rust drops bad entries). */
  set(modules: IslandModules): Promise<IslandModules>;
  /** The choice changed in Settings (the notch page hears it). Returns an unsubscribe function. */
  onChanged(callback: (modules: IslandModules) => void): Promise<() => void>;
}

export const tauriIslandModulesApi: IslandModulesApi = {
  get: () => invoke<IslandModules>('island_modules_get'),
  set: (modules) => invoke<IslandModules>('island_modules_set', { modules }),
  onChanged: (callback) =>
    listen<IslandModules>('notch://modules', (event) => callback(event.payload)),
};
