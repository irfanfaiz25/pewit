import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { toUiError, type DataApi, type Note, type UiError } from '@/lib/ipc/data';
import { UNDO_MS } from '@/features/todos/useWorkspace';

export interface NotesState {
  notes: Note[];
  loading: boolean;
  error: UiError | null;
  /** The note that was just deleted and can still be brought back. */
  lastDeleted: Note | null;
  create: (title: string) => Promise<boolean>;
  save: (note: Note, fields: { title: string; body: string }) => Promise<boolean>;
  setPinned: (note: Note, pinned: boolean) => void;
  remove: (note: Note) => void;
  undoDelete: () => void;
  dismissError: () => void;
}

/** The notes of one Space and the actions on them. Reloads when anything changes anywhere. */
export function useNotes(api: DataApi, spaceId: string | null): NotesState {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const [lastDeleted, setLastDeleted] = useState<Note | null>(null);
  const request = useRef(0);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    const mine = ++request.current;
    if (!spaceId) return;
    try {
      const next = await api.notesList(spaceId);
      if (mine !== request.current) return; // a newer load is on its way
      setNotes(next);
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
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const create = useCallback(
    async (title: string) => {
      if (!spaceId) return false;
      try {
        await api.notesCreate({ spaceId, title });
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, spaceId],
  );

  const save = useCallback(
    async (note: Note, fields: { title: string; body: string }) => {
      if (fields.title === note.title && fields.body === note.body) return true;
      try {
        await api.notesUpdate(note.id, fields);
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api],
  );

  const setPinned = useCallback(
    (note: Note, pinned: boolean) => {
      api.notesSetPinned(note.id, pinned).catch((failure: unknown) => {
        setError(toUiError(failure));
        void load();
      });
    },
    [api, load],
  );

  const remove = useCallback(
    (note: Note) => {
      setNotes((current) => current.filter((item) => item.id !== note.id));
      api
        .notesDelete(note.id)
        .then(() => {
          setLastDeleted(note);
          clearTimeout(undoTimer.current);
          undoTimer.current = setTimeout(() => setLastDeleted(null), UNDO_MS);
        })
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load],
  );

  const undoDelete = useCallback(() => {
    const note = lastDeleted;
    if (!note) return;
    clearTimeout(undoTimer.current);
    setLastDeleted(null);
    api.notesRestore(note.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, lastDeleted]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    notes: spaceId ? notes : [],
    loading,
    error,
    lastDeleted,
    create,
    save,
    setPinned,
    remove,
    undoDelete,
    dismissError,
  };
}
