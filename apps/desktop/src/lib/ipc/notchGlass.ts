import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { NotchBackground } from './generated/NotchBackground';

export type { NotchBackground };

/** The choices Settings offers, in order (D-167). */
export const NOTCH_BACKGROUNDS: readonly NotchBackground[] = ['glass', 'solid'];

/** The black shape as it is drawn, in points. Mirrors `GlassShape` in `src-tauri/src/domain/glass.rs`. */
export interface GlassShape {
  width: number;
  height: number;
  radius: number;
  /** 0 for a notch glued to the edge, `radius` for a floating pill. */
  topRadius: number;
}

/** The motion token the shape moves with; Rust has the same curves (a test keeps them equal). */
export type GlassMotion = 'none' | 'expand' | 'collapse' | 'peek' | 'island';

/** The native glass behind the open panel (D-167). */
export interface NotchGlassApi {
  /** Whether it shows: chosen, working, and not ruled out by an accessibility setting of macOS. */
  get(): Promise<boolean>;
  /** Moves it to a shape, or hides it (`null`). Resolves once the move has started. */
  shape(shape: GlassShape | null, motion: GlassMotion): Promise<void>;
  onChanged(callback: (on: boolean) => void): Promise<() => void>;
}

export const tauriNotchGlassApi: NotchGlassApi = {
  get: () => invoke<boolean>('notch_glass_get'),
  shape: async (shape, motion) => {
    await invoke('notch_glass_shape', { shape, motion });
  },
  onChanged: (callback) => listen<boolean>('notch://glass', (event) => callback(event.payload)),
};

/** The setting itself, for Settings. */
export const tauriNotchBackgroundApi = {
  get: () => invoke<NotchBackground>('notch_background_get'),
  set: (background: NotchBackground) =>
    invoke<null>('notch_background_set', { background }).then(() => undefined),
};
