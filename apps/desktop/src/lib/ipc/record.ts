import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Area } from './generated/Area';
import type { RecordingNow } from './generated/RecordingNow';
import type { RecordingStart } from './generated/RecordingStart';
import type { Taking } from './generated/Taking';

export type { Area, RecordingNow, RecordingStart, Taking };

/** The recording of the screen that runs now (D-214): for the notch and the bar beside the area. */
export interface RecordingNowApi {
  /** `null` when none runs. */
  now(): Promise<RecordingNow | null>;
  /** Stops it, to keep it or to throw it away. */
  end(keep: boolean): Promise<void>;
  /** It started, stopped, or its file is there. */
  onChanged(callback: (now: RecordingNow | null) => void): Promise<() => void>;
}

/** What a panel to choose the area on needs. */
export interface ChooseAreaApi {
  start(): Promise<RecordingStart>;
  /** An area was started on this display, so the other displays have none. */
  here(): Promise<void>;
  /** Records this area; `null`: the person does not want to. */
  choose(area: Area | null): Promise<void>;
  /** An area was started on another display. */
  onElsewhere(callback: () => void): Promise<() => void>;
}

/** What is taken for a new finding while the person chooses a part of the screen (D-215). */
export interface TakingApi {
  /** `null` once they have begun. */
  now(): Promise<Taking | null>;
  /** A key chose the other one. */
  onChanged(callback: (taking: Taking) => void): Promise<() => void>;
}

export const tauriTakingApi: TakingApi = {
  now: () => invoke<Taking | null>('taking_now'),
  onChanged: (callback) => listen<Taking>('taking://changed', (event) => callback(event.payload)),
};

export const tauriRecordingNowApi: RecordingNowApi = {
  now: () => invoke<RecordingNow | null>('record_now'),
  end: async (keep) => {
    await invoke('record_end', { keep });
  },
  onChanged: (callback) =>
    listen<RecordingNow | null>('record://state', (event) => callback(event.payload)),
};

export const tauriChooseAreaApi: ChooseAreaApi = {
  start: () => invoke<RecordingStart>('record_start'),
  here: async () => {
    await invoke('record_here');
  },
  choose: async (area) => {
    await invoke('record_choose', { area });
  },
  onElsewhere: (callback) => {
    // Every page hears of it, also the one it is about.
    const own = getCurrentWindow().label;
    return listen<string>('record://elsewhere', (event) => {
      if (event.payload !== own) callback();
    });
  },
};
