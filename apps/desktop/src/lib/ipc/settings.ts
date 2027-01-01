import { invoke } from '@tauri-apps/api/core';
import { toUiError } from './data';
import { tauriNotchHoverApi, type NotchHover } from './notchHover';
import { tauriNotchBackgroundApi, type NotchBackground } from './notchGlass';
import { tauriNotchStyleApi, type NotchStyle } from './notchStyle';
import { tauriIslandModulesApi, type IslandModules } from './islandModules';
import { tauriNotchSwipeApi } from './notchSwipe';
import { tauriMascotApi, type MascotMode } from './mascot';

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
  | 'invalid'
  | 'needs_modifier'
  | 'taken'
  | 'save_failed'
  | 'unavailable'
  | 'failed'
  | 'no_password'
  | 'secrets_closed'
  | 'unknown';

const KNOWN: SettingsErrorCode[] = [
  'invalid',
  'needs_modifier',
  'taken',
  'save_failed',
  'unavailable',
  'failed',
];

/** What a failed change of the Touch ID switch means here; null when the person only put the question away. */
export function toSecretAskError(error: unknown): SettingsErrorCode | null {
  const failure = toUiError(error);
  if (failure.code !== 'secret') return 'unknown';
  if (failure.why === 'cancelled') return null;
  return failure.why === 'no_password' ? 'no_password' : 'secrets_closed';
}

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
  /** The shortcut that reads text or a QR code from the screen. */
  captureShortcutState(): Promise<ShortcutStatus>;
  captureShortcutSet(shortcut: string): Promise<string>;
  /** The shortcut of a new note in its own window; an empty text is off (D-153). */
  newNoteShortcutState(): Promise<ShortcutStatus>;
  newNoteShortcutSet(shortcut: string): Promise<string>;
  /** The shortcut that takes a finding; an empty text is off (D-155). */
  findingShortcutState(): Promise<ShortcutStatus>;
  findingShortcutSet(shortcut: string): Promise<string>;
  /** How much room the pictures of the findings take, in bytes. */
  findingsBytes(): Promise<number>;
  /** Whether a capture copies what it read to the clipboard by itself. */
  autoCopyGet(): Promise<boolean>;
  autoCopySet(enabled: boolean): Promise<boolean>;
  /** Whether a todo's time also makes a reminder by default. */
  todoReminderGet(): Promise<boolean>;
  todoReminderSet(enabled: boolean): Promise<void>;
  /** Whether Pewit says so when a note looks like it holds a password (D-200). */
  secretNoticeGet(): Promise<boolean>;
  secretNoticeSet(enabled: boolean): Promise<boolean>;
  /** Whether macOS asks for Touch ID or the password before a secret is shown or copied (D-210). */
  secretAskGet(): Promise<boolean>;
  /** macOS asks before it changes, once there was a secret. */
  secretAskSet(enabled: boolean): Promise<boolean>;
  /** "Show alerts in the notch" (D-073). */
  islandAlertsGet(): Promise<boolean>;
  islandAlertsSet(enabled: boolean): Promise<void>;
  /** "Show status in the closed notch" (D-107). */
  islandStatusGet(): Promise<boolean>;
  islandStatusSet(enabled: boolean): Promise<void>;
  /** How lively the lapwing on the island is (D-125). */
  islandMascotGet(): Promise<MascotMode>;
  islandMascotSet(mode: MascotMode): Promise<void>;
  /** Plays every motion of the bird once in the notch ("Show me"). */
  islandMascotPreview(): Promise<void>;
  /** How long the notch waits before the peek opens and closes (D-109). */
  /** How the notch looks on a Mac without a hardware notch (D-137). */
  notchBackgroundGet(): Promise<NotchBackground>;
  notchBackgroundSet(background: NotchBackground): Promise<void>;
  notchStyleGet(): Promise<NotchStyle>;
  notchStyleSet(style: NotchStyle): Promise<void>;
  notchHoverGet(): Promise<NotchHover>;
  notchHoverSet(hover: NotchHover): Promise<NotchHover>;
  /** "Swipe to open and close" (D-111). */
  notchSwipeGet(): Promise<boolean>;
  notchSwipeSet(enabled: boolean): Promise<void>;
  /** Which tabs the panel shows, and in what order (D-116). */
  islandModulesGet(): Promise<IslandModules>;
  islandModulesSet(modules: IslandModules): Promise<IslandModules>;
  loginState(): Promise<LoginState>;
  loginSet(enabled: boolean): Promise<LoginState>;
  panelModeGet(): Promise<PanelModeState>;
  panelModeSet(mode: PanelMode): Promise<PanelModeState>;
}

export const tauriSettingsApi: SettingsApi = {
  shortcutState: () => invoke<ShortcutStatus>('shortcut_state'),
  shortcutSet: (shortcut) => invoke<string>('shortcut_set', { shortcut }),
  captureShortcutState: () => invoke<ShortcutStatus>('capture_shortcut_state'),
  captureShortcutSet: (shortcut) => invoke<string>('capture_shortcut_set', { shortcut }),
  newNoteShortcutState: () => invoke<ShortcutStatus>('new_note_shortcut_state'),
  newNoteShortcutSet: (shortcut) => invoke<string>('new_note_shortcut_set', { shortcut }),
  findingShortcutState: () => invoke<ShortcutStatus>('finding_shortcut_state'),
  findingShortcutSet: (shortcut) => invoke<string>('finding_shortcut_set', { shortcut }),
  findingsBytes: () => invoke<number>('findings_bytes'),
  autoCopyGet: () => invoke<boolean>('capture_auto_copy_get'),
  autoCopySet: (enabled) => invoke<boolean>('capture_auto_copy_set', { enabled }),
  todoReminderGet: () => invoke<boolean>('todo_time_reminder_get'),
  secretNoticeGet: () => invoke<boolean>('secret_notice_get'),
  secretNoticeSet: (enabled) => invoke<boolean>('secret_notice_set', { enabled }),
  secretAskGet: () => invoke<boolean>('secret_ask_get'),
  secretAskSet: (enabled) => invoke<boolean>('secret_ask_set', { enabled }),
  islandAlertsGet: () => invoke<boolean>('island_alerts_get'),
  islandAlertsSet: (enabled) =>
    invoke<null>('island_alerts_set', { enabled }).then(() => undefined),
  islandStatusGet: () => invoke<boolean>('island_status_get'),
  islandStatusSet: (enabled) =>
    invoke<null>('island_status_set', { enabled }).then(() => undefined),
  islandMascotGet: () => tauriMascotApi.get(),
  islandMascotSet: (mode) => tauriMascotApi.set(mode),
  islandMascotPreview: () => tauriMascotApi.preview(),
  notchBackgroundGet: () => tauriNotchBackgroundApi.get(),
  notchBackgroundSet: (background) => tauriNotchBackgroundApi.set(background),
  notchStyleGet: () => tauriNotchStyleApi.get(),
  notchStyleSet: (style) => tauriNotchStyleApi.set(style),
  notchHoverGet: () => tauriNotchHoverApi.get(),
  notchHoverSet: (hover) => tauriNotchHoverApi.set(hover),
  notchSwipeGet: () => tauriNotchSwipeApi.get(),
  notchSwipeSet: (enabled) => tauriNotchSwipeApi.set(enabled),
  islandModulesGet: () => tauriIslandModulesApi.get(),
  islandModulesSet: (modules) => tauriIslandModulesApi.set(modules),
  todoReminderSet: (enabled) =>
    invoke<null>('todo_time_reminder_set', { enabled }).then(() => undefined),
  loginState: () => invoke<LoginState>('login_state'),
  loginSet: (enabled) => invoke<LoginState>('login_set', { enabled }),
  panelModeGet: () => invoke<PanelModeState>('panel_mode_get'),
  panelModeSet: (mode) => invoke<PanelModeState>('panel_mode_set', { mode }),
};
