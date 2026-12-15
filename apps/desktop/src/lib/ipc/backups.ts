import { invoke } from '@tauri-apps/api/core';
import type { BackupInfo } from './generated/BackupInfo';
import type { BackupKind } from './generated/BackupKind';

export type { BackupInfo, BackupKind };

/** The codes of `BackupError` in Rust; anything else is shown as unknown. */
export type BackupErrorCode = 'not_found' | 'unusable' | 'io' | 'unknown';

const KNOWN: readonly string[] = ['not_found', 'unusable', 'io'];

export function toBackupError(error: unknown): BackupErrorCode {
  return typeof error === 'string' && KNOWN.includes(error)
    ? (error as BackupErrorCode)
    : 'unknown';
}

export interface BackupsApi {
  /** Newest first. */
  list(): Promise<BackupInfo[]>;
  /** Replaces today's snapshot with the current data. */
  create(): Promise<void>;
  /** Checks the backup and restarts Pewit to restore it. */
  restore(id: string): Promise<void>;
}

export const tauriBackupsApi: BackupsApi = {
  list: () => invoke<BackupInfo[]>('backups_list'),
  create: async () => {
    await invoke('backups_create');
  },
  restore: async (id) => {
    await invoke('backups_restore', { id });
  },
};
