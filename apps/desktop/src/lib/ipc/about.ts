import { invoke } from '@tauri-apps/api/core';

/** Mirrors `About` in `src-tauri/src/native/about.rs`. */
export interface About {
  name: string;
  version: string;
  development: boolean;
  dataDir: string;
  docsDir: string;
}

export interface AboutApi {
  about(): Promise<About>;
}

export const tauriAboutApi: AboutApi = {
  about: () => invoke<About>('app_about'),
};
