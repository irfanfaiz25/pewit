import { useCallback, useEffect, useRef, useState } from 'react';
import { toUiError, type UiError } from '@/lib/ipc/data';
import type {
  BundleOffer,
  FindingsKind,
  FindingsLink,
  FindingsOffer,
  ListOffer,
  Share,
  ShareApi,
  ShareExpiry,
  ShareKind,
  ShareProgress,
  ShareQr,
} from '@/lib/ipc/share';

/** What the last action did, so the window can say so for a moment (or the island, in a panel). */
export interface ShareNotice {
  kind: 'created' | 'copied' | 'updated' | 'extended' | 'removed' | 'queued' | 'copyFailed';
  share: Share;
}

/** How long a notice stays. */
export const NOTICE_MS = 3000;

export interface SharesControl {
  /** Every link, the newest first; empty until loaded. */
  shares: Share[];
  loaded: boolean;
  /** Whether sharing is on in Settings. Unknown (null) counts as on, so Share does not flicker away. */
  enabled: boolean;
  /** The link of an item that is working or has ended, if any (one being taken back is not counted). */
  forItem: (kind: ShareKind, itemId: string) => Share | undefined;
  /** The id of the link being worked on. */
  busyId: string | null;
  error: UiError | null;
  clearError: () => void;
  notice: ShareNotice | null;
  /**
   * Makes a link and copies it. Resolves with the link and whether it reached the clipboard, or null when
   * making it failed (see `error`).
   */
  create: (
    kind: ShareKind,
    itemId: string,
    days: ShareExpiry,
    includeDocIds?: string[],
  ) => Promise<{ share: Share; copied: boolean } | null>;
  /** As `create`, for the findings of a project or a Space (D-157). */
  createFindings: (
    kind: FindingsKind,
    itemId: string,
    link: FindingsLink,
    onProgress: (progress: ShareProgress) => void,
  ) => Promise<{ share: Share; copied: boolean } | null>;
  /** What a link of findings would show; null if it could not be read (see `error`). */
  findingsOffer: (kind: FindingsKind, itemId: string) => Promise<FindingsOffer | null>;
  /** Lets developers mark findings as fixed, or stops that. */
  setAnswers: (share: Share, on: boolean) => Promise<boolean>;
  /** Lets developers write about findings, or stops that; what they wrote stays (D-187). */
  setWriting: (share: Share, on: boolean) => Promise<boolean>;
  /** The docs a doc links to that can travel with it; null if they could not be found (see `error`). */
  bundleOffer: (itemId: string) => Promise<BundleOffer | null>;
  /** The open todos of a Space that can be shared as a list; null if they could not be read (see `error`). */
  listOffer: (spaceId: string) => Promise<ListOffer | null>;
  /**
   * What a link would carry, for the preview (13G). Its failure is returned, not kept in `error`, so the dialog's
   * own message is left alone.
   */
  preview: (
    kind: ShareKind,
    itemId: string,
    includeDocIds?: string[],
  ) => Promise<{ text: string } | { error: UiError }>;
  copy: (share: Share) => Promise<boolean>;
  /** Copies "Title: link" for a chat. */
  copyText: (share: Share) => Promise<boolean>;
  update: (share: Share) => Promise<boolean>;
  /** The QR code of a live link, or null if it could not be made (see `error`). Not kept anywhere. */
  qr: (share: Share) => Promise<ShareQr | null>;
  /** Keeps a link for more days from now. Resolves with the link as it is now, or null (see `error`). */
  extend: (share: Share, days: ShareExpiry) => Promise<Share | null>;
  /** Turns automatic updating on or off for a link. */
  setAutoSync: (share: Share, on: boolean) => Promise<boolean>;
  revoke: (share: Share) => Promise<boolean>;
  setEnabled: (enabled: boolean) => Promise<void>;
}

interface Options {
  /** Also told of every notice, for a window that shows them elsewhere (the island). */
  onNotice?: (notice: ShareNotice) => void;
}

/** The links to shared docs, notes and todo lists, kept current while the window is open, and what to do with one. */
export function useShares(api: ShareApi, options: Options = {}): SharesControl {
  const [shares, setShares] = useState<Share[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [notice, setNotice] = useState<ShareNotice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onNotice = useRef(options.onNotice);
  useEffect(() => {
    onNotice.current = options.onNotice;
  }, [options.onNotice]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = useCallback((next: ShareNotice) => {
    setNotice(next);
    onNotice.current?.(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);

  const load = useCallback(async (): Promise<Share[] | null> => {
    try {
      const [list, on] = await Promise.all([api.list(), api.enabled()]);
      setShares(list);
      setEnabledState(on);
      setLoaded(true);
      return list;
    } catch (failure) {
      setError(toUiError(failure));
      return null;
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    let stop: (() => void) | undefined;
    let live = true;
    api
      .onChanged(() => void load())
      .then((unlisten) => {
        if (live) stop = unlisten;
        else unlisten();
      })
      .catch(() => {
        // Without the event the list is only as fresh as the last time it was read.
      });
    return () => {
      live = false;
      clearTimeout(first);
      stop?.();
    };
  }, [api, load]);

  const clearError = useCallback(() => setError(null), []);

  const work = useCallback(
    async <T>(id: string | null, job: () => Promise<T>): Promise<T | null> => {
      setBusyId(id);
      setError(null);
      try {
        return await job();
      } catch (failure) {
        setError(toUiError(failure));
        return null;
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  const create = useCallback(
    async (job: () => Promise<Share>) => {
      const made = await work(null, job);
      if (!made) return null;
      setShares((list) => [made, ...list.filter((share) => share.id !== made.id)]);
      // The link is on the clipboard before anyone is told; if the clipboard refuses, they are told that.
      const copied = await api.copyLink(made.id).catch(() => false);
      say({ kind: copied ? 'created' : 'copyFailed', share: made });
      return { share: made, copied };
    },
    [api, say, work],
  );

  const copy = useCallback(
    async (share: Share) => {
      const copied = await work(share.id, () => api.copyLink(share.id));
      say({ kind: copied ? 'copied' : 'copyFailed', share });
      return copied === true;
    },
    [api, say, work],
  );

  const bundleOffer = useCallback(
    async (itemId: string) => {
      try {
        return await api.bundleOffer(itemId);
      } catch {
        // Without the offer the doc is simply shared alone; nothing to tell the person about.
        return null;
      }
    },
    [api],
  );

  const listOffer = useCallback(
    async (spaceId: string) => {
      try {
        return await api.listOffer(spaceId);
      } catch (failure) {
        // Unlike a doc's linked docs, a list has nothing to share without its todos: say why.
        setError(toUiError(failure));
        return null;
      }
    },
    [api],
  );

  const findingsOffer = useCallback(
    async (kind: FindingsKind, itemId: string) => {
      try {
        return await api.findingsOffer(kind, itemId);
      } catch (failure) {
        setError(toUiError(failure));
        return null;
      }
    },
    [api],
  );

  const preview = useCallback(
    async (kind: ShareKind, itemId: string, includeDocIds?: string[]) => {
      try {
        return { text: await api.preview(kind, itemId, includeDocIds) };
      } catch (failure) {
        return { error: toUiError(failure) };
      }
    },
    [api],
  );

  const copyText = useCallback(
    async (share: Share) => {
      const copied = await work(share.id, () => api.copyLinkText(share.id));
      say({ kind: copied ? 'copied' : 'copyFailed', share });
      return copied === true;
    },
    [api, say, work],
  );

  const qr = useCallback(
    async (share: Share) => {
      try {
        return await api.qr(share.id);
      } catch (failure) {
        setError(toUiError(failure));
        return null;
      }
    },
    [api],
  );

  const update = useCallback(
    async (share: Share) => {
      const updated = await work(share.id, () => api.update(share.id));
      if (!updated) {
        // The link may have ended or been taken back meanwhile: show the truth.
        void load();
        return false;
      }
      setShares((list) => list.map((item) => (item.id === updated.id ? updated : item)));
      say({ kind: 'updated', share: updated });
      return true;
    },
    [api, load, say, work],
  );

  const extend = useCallback(
    async (share: Share, days: ShareExpiry) => {
      const extended = await work(share.id, () => api.extend(share.id, days));
      if (!extended) {
        // The link may have ended or been taken back meanwhile: show the truth.
        void load();
        return null;
      }
      setShares((list) => list.map((item) => (item.id === extended.id ? extended : item)));
      say({ kind: 'extended', share: extended });
      return extended;
    },
    [api, load, say, work],
  );

  /** Changes a setting of a link and shows the link as it is then. */
  const change = useCallback(
    async (share: Share, job: () => Promise<Share>) => {
      const next = await work(share.id, job);
      if (!next) {
        void load();
        return false;
      }
      setShares((list) => list.map((item) => (item.id === next.id ? next : item)));
      return true;
    },
    [load, work],
  );

  const revoke = useCallback(
    async (share: Share) => {
      const done = await work(share.id, async () => {
        await api.revoke(share.id);
        return true;
      });
      if (!done) return false;
      const list = await load();
      // Still there, "removing": the service could not be reached, and it is finished later.
      const waiting = list?.find((item) => item.id === share.id)?.state === 'removing';
      say({ kind: waiting ? 'queued' : 'removed', share });
      return true;
    },
    [api, load, say, work],
  );

  const setEnabled = useCallback(
    async (next: boolean) => {
      const done = await work(null, async () => {
        await api.setEnabled(next);
        return true;
      });
      if (done) setEnabledState(next);
    },
    [api, work],
  );

  const forItem = useCallback(
    (kind: ShareKind, itemId: string) =>
      shares.find(
        (share) => share.kind === kind && share.itemId === itemId && share.state !== 'removing',
      ),
    [shares],
  );

  return {
    shares,
    loaded,
    enabled: enabled ?? true,
    forItem,
    busyId,
    error,
    clearError,
    notice,
    create: useCallback(
      (kind, itemId, days, includeDocIds) =>
        create(() => api.create(kind, itemId, days, includeDocIds)),
      [api, create],
    ),
    createFindings: useCallback(
      (kind, itemId, link, onProgress) =>
        create(() => api.createFindings(kind, itemId, link, onProgress)),
      [api, create],
    ),
    findingsOffer,
    setAnswers: useCallback(
      (share, on) => change(share, () => api.setAnswers(share.id, on)),
      [api, change],
    ),
    setWriting: useCallback(
      (share, on) => change(share, () => api.setWriting(share.id, on)),
      [api, change],
    ),
    bundleOffer,
    listOffer,
    preview,
    copy,
    copyText,
    qr,
    update,
    extend,
    setAutoSync: useCallback(
      (share, on) => change(share, () => api.setAutoSync(share.id, on)),
      [api, change],
    ),
    revoke,
    setEnabled,
  };
}
