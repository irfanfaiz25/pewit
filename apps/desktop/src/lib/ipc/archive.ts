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
];

export function toArchiveError(error: unknown): ArchiveErrorCode {
  return typeof error === 'string' && KNOWN.includes(error) ? (error as ArchiveError) : 'unknown';
}

/** The folder dialogs are native and the folder is kept there: the page never sends a path. */
export interface ArchiveApi {
  /** Asks where, writes a new folder there, with the values of secret text only when asked; null when cancelled. */
  exportAll(withSecrets: boolean): Promise<ExportResult | null>;
  /** Asks for an export folder and says what importing it would do; null when cancelled. */
  importPreview(): Promise<ImportSummary | null>;
  /** Imports the folder of the last preview. */
  importApply(): Promise<ImportSummary>;
  importCancel(): Promise<void>;
}

export const tauriArchiveApi: ArchiveApi = {
  exportAll: (withSecrets) => invoke<ExportResult | null>('archive_export', { withSecrets }),
  importPreview: () => invoke<ImportSummary | null>('archive_import_preview'),
  importApply: () => invoke<ImportSummary>('archive_import_apply'),
  importCancel: async () => {
    await invoke('archive_import_cancel');
  },
};
