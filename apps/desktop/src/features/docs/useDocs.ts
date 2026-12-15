import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import { toUiError, type DataApi, type Doc, type UiError } from '@/lib/ipc/data';

export interface DocsState {
  docs: Doc[];
  loading: boolean;
  error: UiError | null;
  /** The doc that was just deleted and can still be brought back. */
  lastDeleted: Doc | null;
  /** Makes a doc with this title; resolves true when it was created. */
  create: (title: string) => Promise<boolean>;
  /** Opens the editor window of a doc. */
  open: (doc: Pick<Doc, 'id'>) => void;
  remove: (doc: Doc) => void;
  undoDelete: () => void;
  dismissError: () => void;
}

/** The docs of one Space and the actions on them. Reloads when anything changes anywhere. */
export function useDocs(api: DataApi, spaceId: string | null): DocsState {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const undo = useUndoOffer<Doc>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    if (!spaceId) return;
    try {
      const next = await api.docsList(spaceId);
      if (mine !== request.current) return; // a newer load is on its way
      setDocs(next);
      setLoading(false);
    } catch (failure) {
      if (mine !== request.current) return;
      setError(toUiError(failure));
      setLoading(false);
    }
  }, [api, spaceId]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const reload = useCallback(() => void load(), [load]);
  useReloadOnChange(api, reload);

  const create = useCallback(
    async (title: string) => {
      if (!spaceId) return false;
      try {
        await api.docsCreate({ spaceId, title });
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, spaceId],
  );

  const open = useCallback(
    (doc: Pick<Doc, 'id'>) => {
      api.docsOpen(doc.id).catch((failure: unknown) => setError(toUiError(failure)));
    },
    [api],
  );

  const remove = useCallback(
    (doc: Doc) => {
      setDocs((current) => current.filter((item) => item.id !== doc.id));
      api
        .docsDelete(doc.id)
        .then(() => undo.offer(doc))
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load, undo],
  );

  const undoDelete = useCallback(() => {
    const doc = undo.offered;
    if (!doc) return;
    undo.clear();
    api.docsRestore(doc.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, undo]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    docs: spaceId ? docs : [],
    loading,
    error,
    lastDeleted: undo.offered,
    create,
    open,
    remove,
    undoDelete,
    dismissError,
  };
}
