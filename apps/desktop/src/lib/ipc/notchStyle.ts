import { invoke } from '@tauri-apps/api/core';
import type { NotchStyle } from './generated/NotchStyle';

export type { NotchStyle };

/** The choices Settings offers, in order (D-137). */
export const NOTCH_STYLES: readonly NotchStyle[] = ['floating', 'attached'];

/** How the notch looks on a Mac without a hardware notch (D-137): a floating pill, or attached to the top edge. */
export interface NotchStyleApi {
  get(): Promise<NotchStyle>;
  /** Saves it and applies it at once; a Mac with a hardware notch ignores it. */
  set(style: NotchStyle): Promise<void>;
}

export const tauriNotchStyleApi: NotchStyleApi = {
  get: () => invoke<NotchStyle>('notch_style_get'),
  set: (style) => invoke<null>('notch_style_set', { style }).then(() => undefined),
};
