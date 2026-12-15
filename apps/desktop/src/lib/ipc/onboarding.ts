import { invoke } from '@tauri-apps/api/core';

export interface OnboardingApi {
  /** Whether the first-run setup was finished or skipped. */
  isDone(): Promise<boolean>;
  /** Marks it done, so it is not shown again. */
  finish(): Promise<void>;
  /** Starts Pewit again (a panel choice applies at the next start). */
  restart(): Promise<void>;
}

export const tauriOnboardingApi: OnboardingApi = {
  isDone: () => invoke<boolean>('onboarding_done'),
  finish: async () => {
    await invoke('onboarding_finish');
  },
  restart: async () => {
    await invoke('app_restart');
  },
};
