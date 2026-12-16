import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { reportVisible } from './perf';

/** Mirrors `StickySize` in `src-tauri/src/domain/placement.rs`. */
export type StickySize = 'normal' | 'collapsed' | 'expanded';

/** Mirrors `StickyState` in `src-tauri/src/native/sticky.rs`. */
export interface StickyInfo {
  pinned: boolean;
  size: StickySize;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

export interface StickyApi {
  state(): Promise<StickyInfo>;
  /** Asks for a size; the native side limits it and returns the size that was applied. */
  resize(width: number, height: number): Promise<[number, number]>;
  /** Keeps the panel on screen after a resize ends; resolves with the final size. */
  settle(): Promise<[number, number]>;
  setPinned(pinned: boolean): Promise<boolean>;
  /** Collapses, expands or restores the panel; resolves with the size now in effect. */
  setSize(size: StickySize): Promise<StickySize>;
  /** Fired when the native side changed the size (a Dock click, a resize by hand). */
  onSize(callback: (size: StickySize) => void): Promise<() => void>;
  hide(): Promise<void>;
  /** Brings the panel up (does nothing to a panel that is already in front). */
  show(): Promise<void>;
  /** Fired right after the shortcut (or anything else) showed the panel. */
  onShown(callback: () => void): Promise<() => void>;
  reportVisible(): Promise<number | null>;
}

export const tauriStickyApi: StickyApi = {
  state: () => invoke<StickyInfo>('sticky_state'),
  resize: (width, height) => invoke<[number, number]>('sticky_resize', { width, height }),
  settle: () => invoke<[number, number]>('sticky_settle'),
  setPinned: (pinned) => invoke<boolean>('sticky_set_pinned', { pinned }),
  setSize: (size) => invoke<StickySize>('sticky_set_size', { size }),
  onSize: (callback) => listen<StickySize>('sticky://size', (event) => callback(event.payload)),
  hide: async () => {
    await invoke('sticky_hide');
  },
  show: async () => {
    await invoke('sticky_show');
  },
  onShown: (callback) => listen('sticky://shown', callback),
  reportVisible: () => reportVisible('sticky'),
};
