import { invoke } from '@tauri-apps/api/core';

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

export interface AboutApi {
  about(): Promise<About>;
}

export const tauriAboutApi: AboutApi = {
  about: () => invoke<About>('app_about'),
};
