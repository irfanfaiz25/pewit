import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export type UpdateChannel = 'stable' | 'beta';

/** Mirrors `Release` in `src-tauri/src/domain/update.rs`. */
export interface Release {
  version: string;
  /** The changelog section of that version. */
  notes: string | null;
}

/** Mirrors `UpdaterError`. */
export type UpdaterErrorCode =
  'not_configured' | 'network' | 'signature' | 'nothing_to_install' | 'busy' | 'failed' | 'storage';

/** Mirrors `Phase`: where an install stands. */
export type UpdatePhase =
  | { kind: 'idle' }
  | { kind: 'downloading'; percent: number | null }
  | { kind: 'installing' }
  | { kind: 'failed'; error: UpdaterErrorCode };

/** Mirrors `UpdaterState` in `src-tauri/src/native/updater.rs`. */
export interface UpdaterState {
  /** False in a build without an update key (development builds). */
  configured: boolean;
  auto: boolean;
  channel: UpdateChannel;
  currentVersion: string;
  lastCheckedAt: number | null;
  available: Release | null;
  /** The person skipped `available`. */
  skipped: boolean;
  phase: UpdatePhase;
  /** What is new in the version now running, until it has been seen. */
  whatsNew: Release | null;
}

/** Mirrors `CheckResult`. */
export type CheckResult =
  { kind: 'up_to_date' } | { kind: 'available'; version: string; notes: string | null };

export interface UpdaterApi {
  state(): Promise<UpdaterState>;
  set(patch: { auto?: boolean; channel?: UpdateChannel }): Promise<UpdaterState>;
  check(): Promise<CheckResult>;
  install(): Promise<void>;
  restart(): Promise<void>;
  skip(version: string): Promise<void>;
  /** "What's new" has been seen. */
  seen(): Promise<void>;
  /** The state changed (a check, the progress of a download). Returns an unsubscribe function. */
  onChanged(callback: () => void): Promise<() => void>;
}

export const tauriUpdaterApi: UpdaterApi = {
  state: () => invoke<UpdaterState>('updater_state'),
  set: (patch) => invoke<UpdaterState>('updater_set', patch),
  check: () => invoke<CheckResult>('updater_check'),
  install: () => invoke<null>('updater_install').then(() => undefined),
  restart: () => invoke<null>('app_restart').then(() => undefined),
  skip: (version) => invoke<null>('updater_skip', { version }).then(() => undefined),
  seen: () => invoke<null>('updater_seen').then(() => undefined),
  onChanged: (callback) => listen('updater://changed', () => callback()),
};

/** The error code the Rust side sent, or `failed` for anything unexpected. */
export function updaterErrorCode(error: unknown): UpdaterErrorCode {
  const known: UpdaterErrorCode[] = [
    'not_configured',
    'network',
    'signature',
    'nothing_to_install',
    'busy',
    'failed',
    'storage',
  ];
  return known.find((code) => code === error) ?? 'failed';
}
