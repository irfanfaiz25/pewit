import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { reportVisible } from './perf';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Mirrors `NotchLayout` in `src-tauri/src/native/notch.rs`. Rust owns the frames. */
export interface NotchLayout {
  /** A hardware notch: the camera housing hides the middle of the closed notch. */
  hasNotch: boolean;
  /** A virtual notch glued to the top edge of a Mac without one (D-137): glued and with ears like a notch, not draggable. */
  attached: boolean;
  /** Concave top-corner radius. Peek and expanded frames already include it on both sides. */
  ear: number;
  collapsed: Rect;
  peek: Rect;
  /** The notch a little wider, with a dot and a count, while something needs the person (D-107). */
  pill: Rect;
  /** The open panel's window: the black body is `expanded.height - dock` high, the dock hangs under it. */
  expanded: Rect;
  /** Height of the area under the open panel's body that holds the floating dock. */
  dock: number;
  /** A message growing out of the notch (D-073); its frame includes the ears like peek's. */
  island: Rect;
  /** The island for a new track (D-143): larger, for the album. */
  track: Rect;
  /** Space between the top of the screen and the shape: the floating pill floats (D-112), a notch does not. */
  gap: number;
  /** Where the floating pill rests: points from the middle of the display (0 with a notch). */
  floatOffset: number;
}

/** Where the open panel's dock is, in the window's own coordinates (top-left). */
export type DockBox = Rect;

export type NotchState = 'collapsed' | 'pill' | 'peek' | 'expanded' | 'island' | 'track';

export interface NotchApi {
  layout(): Promise<NotchLayout>;
  setState(state: NotchState): Promise<void>;
  /** Says where the open panel's dock is (`null`: it is not shown) and how high its body is (`null`: the full height), so the space beside the dock and under a shorter body lets clicks through. */
  setDock(dock: DockBox | null, body?: number | null): Promise<void>;
  /** Slides the floating pill (a Mac without a notch) to `offset` points from the middle; `done` ends the drag and saves the place. */
  floatTo(offset: number, done: boolean): Promise<void>;
  /** Native pointer tracking: `true` on enter, `false` on exit. Returns an unsubscribe function. */
  onPointer(callback: (inside: boolean) => void): Promise<() => void>;
  /** A full-screen app's menu bar slid down over the closed notch (`true`) or went away (D-113). */
  onMenuBar(callback: (down: boolean) => void): Promise<() => void>;
  /** The displays changed and so did the layout (KI-008). Returns an unsubscribe function. */
  onLayoutChanged(callback: (layout: NotchLayout) => void): Promise<() => void>;
  /** The global shortcut was pressed: open the panel if it is closed, close it if it is open. */
  onToggle(callback: () => void): Promise<() => void>;
  /** The Dock icon was clicked: open the panel, and leave it open when it already is. */
  onOpen(callback: () => void): Promise<() => void>;
  /** Reports that the panel was painted after the shortcut; resolves with the latency in ms. */
  reportVisible(): Promise<number | null>;
}

export const tauriNotchApi: NotchApi = {
  layout: () => invoke<NotchLayout>('notch_layout'),
  setState: async (state) => {
    await invoke('notch_set_state', { state });
  },
  setDock: async (dock, body) => {
    await invoke('notch_set_dock', { dock, body: body ?? null });
  },
  floatTo: async (offset, done) => {
    await invoke('notch_float_to', { offset, done });
  },
  onPointer: (callback) => listen<boolean>('notch://pointer', (event) => callback(event.payload)),
  onMenuBar: (callback) => listen<boolean>('notch://menubar', (event) => callback(event.payload)),
  onLayoutChanged: (callback) =>
    listen<NotchLayout>('notch://layout', (event) => callback(event.payload)),
  onToggle: (callback) => listen('panel://toggle', callback),
  onOpen: (callback) => listen('notch://open', callback),
  reportVisible: () => reportVisible('notch'),
};
