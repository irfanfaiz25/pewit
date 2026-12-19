import { invoke } from '@tauri-apps/api/core';
import type { NowList } from './generated/NowList';

export type { NowKind } from './generated/NowKind';
export type { NowList } from './generated/NowList';
export type { NowRow } from './generated/NowRow';

/** The "Now" list of the island's Home tab (D-100): what needs the person, most urgent first. */
export interface NowApi {
  list(limit: number): Promise<NowList>;
}

export const tauriNowApi: NowApi = {
  list: (limit) => invoke('now_list', { limit }),
};
