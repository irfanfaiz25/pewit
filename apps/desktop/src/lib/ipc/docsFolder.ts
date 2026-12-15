import { invoke } from '@tauri-apps/api/core';
import type { MovePlan } from './generated/MovePlan';
import type { MoveProblem } from './generated/MoveProblem';

export type { MovePlan, MoveProblem };

/** Mirrors `DocsFolderState` in `src-tauri/src/native/docs_folder.rs`. */
export interface DocsFolderState {
  path: string;
  isDefault: boolean;
  available: boolean;
  restartNeeded: boolean;
  nextPath: string | null;
}

export type DocsFolderErrorCode =
  'nothing_to_move' | 'blocked' | 'copy_failed' | 'save_failed' | 'failed' | 'unknown';

const KNOWN: readonly string[] = [
  'nothing_to_move',
  'blocked',
  'copy_failed',
  'save_failed',
  'failed',
];

export function toDocsFolderError(error: unknown): DocsFolderErrorCode {
  return typeof error === 'string' && KNOWN.includes(error)
    ? (error as DocsFolderErrorCode)
    : 'unknown';
}

/** The folder is chosen in the native dialog and kept there: the page never sends a path. */
export interface DocsFolderApi {
  state(): Promise<DocsFolderState>;
  /** Asks for a folder and says what moving the docs there would do; null when cancelled. */
  preview(): Promise<MovePlan | null>;
  /** Copies the docs to the folder of the last preview and saves it for the next start. */
  apply(): Promise<DocsFolderState>;
  /** Back to the default folder at the next start. */
  reset(): Promise<DocsFolderState>;
  cancel(): Promise<void>;
  restart(): Promise<void>;
}

export const tauriDocsFolderApi: DocsFolderApi = {
  state: () => invoke<DocsFolderState>('docs_folder_state'),
  preview: () => invoke<MovePlan | null>('docs_folder_preview'),
  apply: () => invoke<DocsFolderState>('docs_folder_apply'),
  reset: () => invoke<DocsFolderState>('docs_folder_reset'),
  cancel: async () => {
    await invoke('docs_folder_cancel');
  },
  restart: async () => {
    await invoke('app_restart');
  },
};
