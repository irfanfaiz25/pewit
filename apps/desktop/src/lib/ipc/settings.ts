import { invoke } from '@tauri-apps/api/core';

/** Mirrors `LoginState` in `src-tauri/src/native/login.rs`. */
export interface LoginState {
  enabled: boolean;
  /** False in development builds, which never register themselves to start at login. */
  available: boolean;
}

/** The codes of `ShortcutError` and `LoginError` in Rust; anything else is shown as unknown. */
export type SettingsErrorCode =
  'invalid' | 'needs_modifier' | 'taken' | 'save_failed' | 'unavailable' | 'failed' | 'unknown';

const KNOWN: SettingsErrorCode[] = [
  'invalid',
  'needs_modifier',
  'taken',
  'save_failed',
  'unavailable',
  'failed',
];

export function toSettingsError(error: unknown): SettingsErrorCode {
  return typeof error === 'string' && (KNOWN as string[]).includes(error)
    ? (error as SettingsErrorCode)
    : 'unknown';
}

export interface SettingsApi {
  shortcutGet(): Promise<string>;
  /** Resolves to the shortcut that was saved. */
  shortcutSet(shortcut: string): Promise<string>;
  loginState(): Promise<LoginState>;
  loginSet(enabled: boolean): Promise<LoginState>;
}

export const tauriSettingsApi: SettingsApi = {
  shortcutGet: () => invoke<string>('shortcut_get'),
  shortcutSet: (shortcut) => invoke<string>('shortcut_set', { shortcut }),
  loginState: () => invoke<LoginState>('login_state'),
  loginSet: (enabled) => invoke<LoginState>('login_set', { enabled }),
};
