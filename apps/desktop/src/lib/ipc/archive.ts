import { invoke } from '@tauri-apps/api/core';
import type { ArchiveError } from './generated/ArchiveError';
import type { ExportResult } from './generated/ExportResult';
import type { ImportSummary } from './generated/ImportSummary';
import type { KindSummary } from './generated/KindSummary';

export type { ArchiveError, ExportResult, ImportSummary, KindSummary };

export type ArchiveErrorCode = ArchiveError | 'unknown';

const KNOWN: readonly string[] = [
  'not_an_export',
  'too_new',
  'unreadable',
  'io',
  'nothing_to_import',
  'storage',
  'short_password',
  'wrong_password',
  'secrets_closed',
];

/** The least a password for an export has (`MIN_PASSWORD` in Rust). */
export const MIN_PASSWORD = 8;

export function toArchiveError(error: unknown): ArchiveErrorCode {
  return typeof error === 'string' && KNOWN.includes(error) ? (error as ArchiveError) : 'unknown';
}

/** The folder dialogs are native and the folder is kept there: the page never sends a path. */
export interface ArchiveApi {
  /**
   * Asks where and writes a new folder there; null when cancelled. Secret text comes along only with a password, which
   * seals it (D-210).
   */
  exportAll(password: string | null): Promise<ExportResult | null>;
  /** Asks for an export folder and says what importing it would do; null when cancelled. */
  importPreview(): Promise<ImportSummary | null>;
  /** Imports the folder of the last preview, with its secrets when the password of the export is given. */
  importApply(password: string | null): Promise<ImportSummary>;
  importCancel(): Promise<void>;
}

export const tauriArchiveApi: ArchiveApi = {
  exportAll: (password) => invoke<ExportResult | null>('archive_export', { password }),
  importPreview: () => invoke<ImportSummary | null>('archive_import_preview'),
  importApply: (password) => invoke<ImportSummary>('archive_import_apply', { password }),
  importCancel: async () => {
    await invoke('archive_import_cancel');
  },
};
