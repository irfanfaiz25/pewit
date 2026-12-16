import { invoke } from '@tauri-apps/api/core';

export type UpdateChannel = 'stable' | 'beta';

/** Mirrors `UpdaterState` in `src-tauri/src/native/updater.rs`. */
export interface UpdaterState {
  /** False in a build without an update key (development builds). */
  configured: boolean;
  auto: boolean;
  channel: UpdateChannel;
  currentVersion: string;
  lastCheckedAt: number | null;
}

/** Mirrors `CheckResult`. */
export type CheckResult =
  { kind: 'up_to_date' } | { kind: 'available'; version: string; notes: string | null };

/** Mirrors `UpdaterError`. */
export type UpdaterErrorCode =
  'not_configured' | 'network' | 'signature' | 'nothing_to_install' | 'failed' | 'storage';

export interface UpdaterApi {
  state(): Promise<UpdaterState>;
  set(patch: { auto?: boolean; channel?: UpdateChannel }): Promise<UpdaterState>;
  check(): Promise<CheckResult>;
  install(): Promise<void>;
  restart(): Promise<void>;
}

export const tauriUpdaterApi: UpdaterApi = {
  state: () => invoke<UpdaterState>('updater_state'),
  set: (patch) => invoke<UpdaterState>('updater_set', patch),
  check: () => invoke<CheckResult>('updater_check'),
  install: () => invoke<null>('updater_install').then(() => undefined),
  restart: () => invoke<null>('app_restart').then(() => undefined),
};

/** The error code the Rust side sent, or `failed` for anything unexpected. */
export function updaterErrorCode(error: unknown): UpdaterErrorCode {
  const known: UpdaterErrorCode[] = [
    'not_configured',
    'network',
    'signature',
    'nothing_to_install',
    'failed',
    'storage',
  ];
  return known.find((code) => code === error) ?? 'failed';
}
