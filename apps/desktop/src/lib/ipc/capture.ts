import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface RecognizedCode {
  payload: string;
  symbology: string;
}

/** Mirrors `CaptureOutcome` in `src-tauri/src/native/capture.rs`. */
export interface CaptureOutcome {
  text: string;
  codes: RecognizedCode[];
  copied: 'text' | 'code' | 'skipped' | 'nothing';
  recognizeMs: number;
}

/** Mirrors `CaptureError`; the UI maps each code to a translated message. */
export type CaptureErrorCode =
  | 'permission_denied'
  | 'cancelled'
  | 'capture_failed'
  | 'recognition_failed'
  | 'unsafe_link'
  | 'open_failed'
  | 'save_failed';

const KNOWN_CODES: readonly string[] = [
  'permission_denied',
  'cancelled',
  'capture_failed',
  'recognition_failed',
  'unsafe_link',
  'open_failed',
  'save_failed',
];

/** Tauri rejects with the serialized Rust error, which is the code as a string. */
export function toCaptureErrorCode(error: unknown): CaptureErrorCode {
  return typeof error === 'string' && KNOWN_CODES.includes(error)
    ? (error as CaptureErrorCode)
    : 'capture_failed';
}

export interface CaptureApi {
  captureText(): Promise<CaptureOutcome>;
  copyText(value: string): Promise<boolean>;
  openLink(link: string): Promise<void>;
  openScreenRecordingSettings(): Promise<void>;
  /** Called when the capture shortcut is pressed. Returns an unsubscribe function. */
  onStartRequested(callback: () => void): Promise<() => void>;
}

export const tauriCaptureApi: CaptureApi = {
  captureText: () => invoke<CaptureOutcome>('capture_text'),
  copyText: (value) => invoke<boolean>('copy_text', { value }),
  openLink: async (link) => {
    await invoke('open_link', { link });
  },
  openScreenRecordingSettings: async () => {
    await invoke('open_screen_recording_settings');
  },
  onStartRequested: (callback) => listen('capture://start', () => callback()),
};
