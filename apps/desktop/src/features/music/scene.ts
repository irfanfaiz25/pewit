import type { ComponentType } from 'react';
import type { MusicAction, Track } from '@/lib/ipc/music';
import type { Shape } from './edge';
import type { Playhead } from './usePlayhead';

/** The black shape a view is drawn in: what the ticks along its edge have to follow. */
export type Frame = Shape;

/** What every look gets to draw a track with. */
export interface Scene {
  track: Track;
  art: string | null;
  playhead: Playhead;
  /** Nothing may move by itself: Reduce Motion, or nobody sees it. */
  still: boolean;
  /** The view can be seen; its buttons are in the tab order only then. */
  shown: boolean;
  act: (action: MusicAction) => Promise<boolean>;
}

/** A scene in the black shape itself, for a look that draws along its edge. */
export interface FramedScene extends Scene {
  frame: Frame;
}

/**
 * One look of the music module (D-143): the same four places, drawn its own way. A new look is one file with these
 * four, one row in `looks.ts`, and its name in Rust's `MusicStyle`.
 */
export interface Look {
  /** The closed notch. On a real notch only the two ends show, so nothing that matters may be in the middle. */
  Pill: ComponentType<FramedScene & { middleSeen: boolean }>;
  /** The island when a new track starts. */
  Message: ComponentType<FramedScene & { top: number }>;
  /** The Music tab. */
  Tab: ComponentType<FramedScene>;
  /** The row on Home, as wide as the room it gets. */
  Strip: ComponentType<Scene>;
}
