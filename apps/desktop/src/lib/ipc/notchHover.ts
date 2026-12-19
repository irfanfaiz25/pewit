import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** Mirrors `NotchHover` in `src-tauri/src/domain/hover.rs` (D-109). Milliseconds. */
export interface NotchHover {
  /** From the pointer entering the notch to the peek opening. */
  openMs: number;
  /** From the pointer leaving the peek to the peek closing. */
  closeMs: number;
}

/** The waits Settings offers; Rust keeps any value between the first and the last. */
export const HOVER_STEPS_MS = [100, 250, 500, 1000] as const;

/** The defaults, the same as Rust's, used until the stored values arrive. */
export const HOVER_DEFAULT: NotchHover = { openMs: 100, closeMs: 250 };

export interface NotchHoverApi {
  get(): Promise<NotchHover>;
  set(hover: NotchHover): Promise<NotchHover>;
  /** The waits changed in Settings (the notch page hears it). Returns an unsubscribe function. */
  onChanged(callback: (hover: NotchHover) => void): Promise<() => void>;
}

export const tauriNotchHoverApi: NotchHoverApi = {
  get: () => invoke<NotchHover>('notch_hover_get'),
  set: (hover) => invoke<NotchHover>('notch_hover_set', { hover }),
  onChanged: (callback) => listen<NotchHover>('notch://hover', (event) => callback(event.payload)),
};
