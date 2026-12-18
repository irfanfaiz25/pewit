import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { Share } from './generated/Share';
import type { BundleCandidate } from './generated/BundleCandidate';
import type { BundleOffer } from './generated/BundleOffer';
import type { ListCandidate } from './generated/ListCandidate';
import type { ListOffer } from './generated/ListOffer';
import type { ShareQr } from './generated/ShareQr';
import type { ShareKind } from './generated/ShareKind';
import type { ShareState } from './generated/ShareState';
import type { SyncState } from './generated/SyncState';

export type {
  BundleCandidate,
  BundleOffer,
  ListCandidate,
  ListOffer,
  Share,
  ShareKind,
  ShareQr,
  ShareState,
  SyncState,
};

/** How long a link works, in days (D-078). A week is the default. */
export const SHARE_EXPIRIES = [1, 7, 30] as const;
export type ShareExpiry = (typeof SHARE_EXPIRIES)[number];
export const DEFAULT_SHARE_EXPIRY: ShareExpiry = 7;

/** Links to shared docs, notes and todo lists (D-078). The key and the delete token never come to the page. */
export interface ShareApi {
  /** Every link, the newest first, whatever its state. */
  list(): Promise<Share[]>;
  /** Encrypts the item and makes a link that ends after `expiresInDays`. */
  create(
    kind: ShareKind,
    itemId: string,
    expiresInDays: ShareExpiry,
    /**
     * Docs that travel with a doc, from `bundleOffer`: one link, one key, one end for all of them. For a list
     * (`todos`, whose item is the Space), the todos it shows, in order, from `listOffer`.
     */
    includeDocIds?: string[],
  ): Promise<Share>;
  /** The docs a doc links to, which can travel with it, and the sizes to check them against. Sends nothing. */
  bundleOffer(itemId: string): Promise<BundleOffer>;
  /** The open todos of a Space, which can be shared as a list (13E). Sends nothing. */
  listOffer(spaceId: string): Promise<ListOffer>;
  /**
   * The exact text a link to this item would carry (13G): nothing is encrypted or sent, and it works with sharing
   * off. `includeDocIds` as for `create`.
   */
  preview(kind: ShareKind, itemId: string, includeDocIds?: string[]): Promise<string>;
  /** Puts the item as it is now behind the same link. */
  update(id: string): Promise<Share>;
  /** Keeps a link for 1, 7 or 30 more days from now (never shorter than it is); what it shows is unchanged. */
  extend(id: string, expiresInDays: ShareExpiry): Promise<Share>;
  /** Turns "Update automatically when I save" on or off for a link (off until turned on). */
  setAutoSync(id: string, on: boolean): Promise<Share>;
  /** Takes a link back; if there is no connection it is finished later. */
  revoke(id: string): Promise<void>;
  /** Puts the link on the clipboard. False when the clipboard refused. */
  copyLink(id: string): Promise<boolean>;
  /** Puts the link with its title ("Plan: https://…") on the clipboard. False when the clipboard refused. */
  copyLinkText(id: string): Promise<boolean>;
  /** The QR code of a live link. It holds the key: show it, never keep it. */
  qr(id: string): Promise<ShareQr>;
  /** Whether sharing is turned on in Settings. */
  enabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  /** Called when any link changes, in any window. Returns an unsubscribe function. */
  onChanged(callback: () => void): Promise<() => void>;
}

/** How long edits must be quiet before the links are read again. */
const EDIT_SETTLE_MS = 600;

export const tauriShareApi: ShareApi = {
  list: () => invoke<Share[]>('shares_list'),
  create: (kind, itemId, expiresInDays, includeDocIds) =>
    invoke<Share>('share_create', { kind, itemId, expiresInDays, includeDocIds }),
  bundleOffer: (itemId) => invoke<BundleOffer>('share_bundle_offer', { itemId }),
  listOffer: (spaceId) => invoke<ListOffer>('share_list_offer', { spaceId }),
  preview: (kind, itemId, includeDocIds) =>
    invoke<string>('share_preview', { kind, itemId, includeDocIds }),
  update: (id) => invoke<Share>('share_update', { id }),
  extend: (id, expiresInDays) => invoke<Share>('share_extend', { id, expiresInDays }),
  setAutoSync: (id, on) => invoke<Share>('share_set_auto_sync', { id, on }),
  revoke: async (id) => {
    await invoke('share_revoke', { id });
  },
  copyLink: (id) => invoke<boolean>('share_copy_link', { id }),
  copyLinkText: (id) => invoke<boolean>('share_copy_link_text', { id }),
  qr: (id) => invoke<ShareQr>('share_qr', { id }),
  enabled: () => invoke<boolean>('shares_enabled'),
  setEnabled: async (enabled) => {
    await invoke('shares_set_enabled', { enabled });
  },
  // A change to a link, or to a doc, note, todo or Space (which can make a link "changed since shared"). Edits
  // come in bursts while typing, so those are gathered into one call.
  onChanged: async (callback) => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const stop = await listen<ItemsChanged>('items:changed', (event) => {
      const { entity } = event.payload;
      if (entity === 'share') callback();
      else if (entity === 'note' || entity === 'doc' || entity === 'todo' || entity === 'space') {
        clearTimeout(pending);
        pending = setTimeout(callback, EDIT_SETTLE_MS);
      }
    });
    return () => {
      clearTimeout(pending);
      stop();
    };
  },
};
