import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Timer } from './generated/Timer';
import type { TimerAction } from './generated/TimerAction';

export type { Timer } from './generated/Timer';
export type { TimerAction } from './generated/TimerAction';
export type { TimerKind } from './generated/TimerKind';

/** The island's timer (D-138). Rust keeps it and notices its end; the page only draws it. */
export interface TimerApi {
  get(): Promise<Timer | null>;
  act(action: TimerAction): Promise<Timer | null>;
  /** The timer changed (an action, or it reached its end). Returns an unsubscribe function. */
  onChanged(callback: (timer: Timer | null) => void): Promise<() => void>;
}

export const tauriTimerApi: TimerApi = {
  get: () => invoke<Timer | null>('timer_get'),
  act: (action) => invoke<Timer | null>('timer_act', { action }),
  onChanged: (callback) =>
    listen<Timer | null>('timer:changed', (event) => callback(event.payload)),
};
