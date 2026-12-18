import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { Share } from './generated/Share';
import type { ShareKind } from './generated/ShareKind';
import type { ShareState } from './generated/ShareState';

export type { Share, ShareKind, ShareState };

/** How long a link works, in days (D-078). A week is the default. */
export const SHARE_EXPIRIES = [1, 7, 30] as const;
export type ShareExpiry = (typeof SHARE_EXPIRIES)[number];
export const DEFAULT_SHARE_EXPIRY: ShareExpiry = 7;

/** Links to shared docs and notes (D-078). The key and the delete token never come to the page. */
export interface ShareApi {
  /** Every link, the newest first, whatever its state. */
  list(): Promise<Share[]>;
  /** Encrypts the item and makes a link that ends after `expiresInDays`. */
  create(kind: ShareKind, itemId: string, expiresInDays: ShareExpiry): Promise<Share>;
  /** Puts the item as it is now behind the same link. */
  update(id: string): Promise<Share>;
  /** Keeps a link for 1, 7 or 30 more days from now (never shorter than it is); what it shows is unchanged. */
  extend(id: string, expiresInDays: ShareExpiry): Promise<Share>;
  /** Takes a link back; if there is no connection it is finished later. */
  revoke(id: string): Promise<void>;
  /** Puts the link on the clipboard. False when the clipboard refused. */
  copyLink(id: string): Promise<boolean>;
  /** Whether sharing is turned on in Settings. */
  enabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  /** Called when any link changes, in any window. Returns an unsubscribe function. */
  onChanged(callback: () => void): Promise<() => void>;
}

export const tauriShareApi: ShareApi = {
  list: () => invoke<Share[]>('shares_list'),
  create: (kind, itemId, expiresInDays) =>
    invoke<Share>('share_create', { kind, itemId, expiresInDays }),
  update: (id) => invoke<Share>('share_update', { id }),
  extend: (id, expiresInDays) => invoke<Share>('share_extend', { id, expiresInDays }),
  revoke: async (id) => {
    await invoke('share_revoke', { id });
  },
  copyLink: (id) => invoke<boolean>('share_copy_link', { id }),
  enabled: () => invoke<boolean>('shares_enabled'),
  setEnabled: async (enabled) => {
    await invoke('shares_set_enabled', { enabled });
  },
  // Only a change to a link matters here; the event is also sent for every edit of every item.
  onChanged: (callback) =>
    listen<ItemsChanged>('items:changed', (event) => {
      if (event.payload.entity === 'share') callback();
    }),
};
