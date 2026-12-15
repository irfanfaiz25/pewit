import { invoke } from '@tauri-apps/api/core';

/** Mirrors `LoginState` in `src-tauri/src/native/login.rs`. */
export interface LoginState {
  enabled: boolean;
  /** False in development builds, which never register themselves to start at login. */
  available: boolean;
}

export const PANEL_MODES = ['auto', 'notch', 'sticky', 'both'] as const;
export type PanelMode = (typeof PANEL_MODES)[number];

/** Mirrors `PanelModeState` in `src-tauri/src/native/panel_mode.rs`. */
export interface PanelModeState {
  mode: PanelMode;
  /** The saved choice shows other panels than the open ones; it applies at the next start. */
  restartNeeded: boolean;
  hasNotch: boolean;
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

/** Mirrors `ShortcutStatus` in `src-tauri/src/native/shortcut.rs`. */
export interface ShortcutStatus {
  shortcut: string;
  /** False when the shortcut is not registered (another app uses the combination). */
  active: boolean;
}

export interface SettingsApi {
  shortcutState(): Promise<ShortcutStatus>;
  /** Resolves to the shortcut that was saved. */
  shortcutSet(shortcut: string): Promise<string>;
  loginState(): Promise<LoginState>;
  loginSet(enabled: boolean): Promise<LoginState>;
  panelModeGet(): Promise<PanelModeState>;
  panelModeSet(mode: PanelMode): Promise<PanelModeState>;
}

export const tauriSettingsApi: SettingsApi = {
  shortcutState: () => invoke<ShortcutStatus>('shortcut_state'),
  shortcutSet: (shortcut) => invoke<string>('shortcut_set', { shortcut }),
  loginState: () => invoke<LoginState>('login_state'),
  loginSet: (enabled) => invoke<LoginState>('login_set', { enabled }),
  panelModeGet: () => invoke<PanelModeState>('panel_mode_get'),
  panelModeSet: (mode) => invoke<PanelModeState>('panel_mode_set', { mode }),
};
