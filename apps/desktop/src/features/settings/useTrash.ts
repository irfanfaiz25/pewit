import { useCallback, useEffect, useState } from 'react';
import { toUiError, type UiError } from '@/lib/ipc/data';
import type { TrashApi, TrashItem } from '@/lib/ipc/trash';

export interface Trash {
  /** The most recently deleted first; null until known. */
  items: TrashItem[] | null;
  spaceNames: Record<string, string>;
  /** The id of the item being restored or removed. */
  busyId: string | null;
  error: UiError | null;
  restore: (item: TrashItem) => Promise<void>;
  deleteNow: (item: TrashItem) => Promise<void>;
}

/** Recently deleted: the list, kept current while Settings is open, and what to do with an item. */
export function useTrash(api: TrashApi): Trash {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [spaceNames, setSpaceNames] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, names] = await Promise.all([api.list(), api.spaceNames()]);
      setItems(list);
      setSpaceNames(names);
    } catch (failure) {
      setError(toUiError(failure));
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

  const act = useCallback(
    async (item: TrashItem, work: () => Promise<void>) => {
      setBusyId(item.id);
      try {
        await work();
        setError(null);
        // Gone from the list at once; the change event reloads the truth.
        setItems((current) => current?.filter((entry) => entry.id !== item.id) ?? null);
      } catch (failure) {
        setError(toUiError(failure));
        await load();
      } finally {
        setBusyId(null);
      }
    },
    [load],
  );

  const restore = useCallback(
    (item: TrashItem) => act(item, () => api.restore(item.kind, item.id)),
    [act, api],
  );
  const deleteNow = useCallback(
    (item: TrashItem) => act(item, () => api.deleteNow(item.kind, item.id)),
    [act, api],
  );

  return { items, spaceNames, busyId, error, restore, deleteNow };
}
