import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Mirrors `NotchLayout` in `src-tauri/src/native/notch.rs`. Rust owns the frames. */
export interface NotchLayout {
  hasNotch: boolean;
  /** Concave top-corner radius. Peek and expanded frames already include it on both sides. */
  ear: number;
  collapsed: Rect;
  peek: Rect;
  expanded: Rect;
}

export type NotchState = 'collapsed' | 'peek' | 'expanded';

export interface NotchApi {
  layout(): Promise<NotchLayout>;
  setState(state: NotchState): Promise<void>;
  /** Native pointer tracking: `true` on enter, `false` on exit. Returns an unsubscribe function. */
  onPointer(callback: (inside: boolean) => void): Promise<() => void>;
}

export const tauriNotchApi: NotchApi = {
  layout: () => invoke<NotchLayout>('notch_layout'),
  setState: async (state) => {
    await invoke('notch_set_state', { state });
  },
  onPointer: (callback) => listen<boolean>('notch://pointer', (event) => callback(event.payload)),
};
