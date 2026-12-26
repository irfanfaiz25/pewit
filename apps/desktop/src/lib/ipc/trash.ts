import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Space } from './generated/Space';
import type { TrashItem } from './generated/TrashItem';
import type { TrashKind } from './generated/TrashKind';

export type { TrashItem, TrashKind };

/** Recently deleted (Settings → Data): the todos, notes, docs and findings deleted in the last 30 days. */
export interface TrashApi {
  /** The most recently deleted first. */
  list(): Promise<TrashItem[]>;
  restore(kind: TrashKind, id: string): Promise<void>;
  /** Removes one item for good, before its 30 days are up. */
  deleteNow(kind: TrashKind, id: string): Promise<void>;
  /** The name of every Space (archived ones too), to say where an item was. */
  spaceNames(): Promise<Record<string, string>>;
  /** Called after anything changes in any window (a delete in the panel adds to the list). */
  onChanged(callback: () => void): Promise<() => void>;
}

export const tauriTrashApi: TrashApi = {
  list: () => invoke<TrashItem[]>('trash_list'),
  restore: async (kind, id) => {
    await invoke('trash_restore', { kind, id });
  },
  deleteNow: async (kind, id) => {
    await invoke('trash_delete_now', { kind, id });
  },
  spaceNames: async () => {
    const spaces = await invoke<Space[]>('spaces_list', { includeArchived: true });
    return Object.fromEntries(spaces.map((space) => [space.id, space.name]));
  },
  onChanged: (callback) => listen('items:changed', () => callback()),
};
