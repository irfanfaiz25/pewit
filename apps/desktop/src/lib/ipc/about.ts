import { invoke } from '@tauri-apps/api/core';
import type { LastStop } from './generated/LastStop';

/** Mirrors `About` in `src-tauri/src/native/about.rs`. */
export interface About {
  name: string;
  version: string;
  development: boolean;
  dataDir: string;
  docsDir: string;
  /** Where crash reports are written, and how many there are. They stay on this Mac. */
  logsDir: string;
  crashReports: number;
}

export type { LastStop } from './generated/LastStop';

export interface AboutApi {
  about(): Promise<About>;
  /** The last run that did not end by itself, or null. Its report names nobody and is only copied by the person. */
  lastStop(): Promise<LastStop | null>;
  copy(text: string): Promise<boolean>;
}

export const tauriAboutApi: AboutApi = {
  about: () => invoke<About>('app_about'),
  lastStop: () => invoke<LastStop | null>('app_last_stop'),
  copy: (text) => invoke<boolean>('copy_text', { value: text }),
};
