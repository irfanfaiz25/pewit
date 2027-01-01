import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import {
  toUiError,
  type DataApi,
  type Note,
  type NoteColor,
  type PromotedNote,
  type UiError,
} from '@/lib/ipc/data';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import { useNoteSecrets, type NoteSecrets } from './useNoteSecrets';
import { useNotePrivacy, type NotePrivacy } from './useNotePrivacy';

export interface NotesState {
  notes: Note[];
  loading: boolean;
  error: UiError | null;
  /** The note that was just deleted and can still be brought back. */
  lastDeleted: Note | null;
  create: (title: string) => Promise<boolean>;
  save: (note: Note, fields: { title: string; body: string }) => Promise<boolean>;
  /** The note as it was before it was written in; offered for a few seconds. */
  lastEdited: Note | null;
  offerEditUndo: (before: Note) => void;
  undoEdit: () => void;
  setPinned: (note: Note, pinned: boolean) => void;
  /** Gives the note a paper colour (shown at once). */
  setColor: (note: Note, color: NoteColor) => void;
  /** Notes only the person sees (D-199). */
  privacy: NotePrivacy;
  /** Text in notes only the person sees (D-200). */
  secrets: NoteSecrets;
  remove: (note: Note) => void;
  /** The note that was just moved to another Space, and where; offered for a few seconds. */
  lastMoved: { note: Note; to: string } | null;
  /** Moves the note to another Space (undoable). */
  move: (note: Note, to: { id: string; name: string }) => void;
  undoMove: () => void;
  /** Pops the note out into a window of its own, or brings that window to the front (D-071). */
  popOut: (note: Note) => void;
  /** Puts a popped note back in the list. */
  popIn: (note: Note) => void;
  undoDelete: () => void;
  /** The note that just became a doc, and the doc; offered for a few seconds, to open or undo. */
  lastPromoted: PromotedNote | null;
  /** Turns the note into a doc in the same Space and deletes the note (undoable). */
  promote: (note: Note) => void;
  undoPromote: () => void;
  openPromoted: () => void;
  dismissError: () => void;
}

/** The notes of one Space and the actions on them. Reloads when anything changes anywhere. */
export function useNotes(api: DataApi, spaceId: string | null): NotesState {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UiError | null>(null);
  const undo = useUndoOffer<Note>();
  const moved = useUndoOffer<{ note: Note; to: string }>();
  const promoted = useUndoOffer<PromotedNote>();
  const edited = useUndoOffer<Note>();
  const privacy = useNotePrivacy(api, setError);
  const secrets = useNoteSecrets(api, setError);
  const request = useRef(0);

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

  const undoEdit = useCallback(() => {
    const note = edited.offered;
    if (!note) return;
    edited.clear();
    void save(note, { title: note.title, body: note.body });
  }, [edited, save]);

  const setPinned = useCallback(
    (note: Note, pinned: boolean) => {
      api.notesSetPinned(note.id, pinned).catch((failure: unknown) => {
        setError(toUiError(failure));
        void load();
      });
    },
    [api, load],
  );

  const setColor = useCallback(
    (note: Note, color: NoteColor) => {
      setNotes((current) =>
        current.map((item) => (item.id === note.id ? { ...item, color } : item)),
      );
      api.notesSetColor(note.id, color).catch((failure: unknown) => {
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
        .then(() => undo.offer(note))
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load, undo],
  );

  const move = useCallback(
    (note: Note, to: { id: string; name: string }) => {
      setNotes((current) => current.filter((item) => item.id !== note.id));
      api
        .notesUpdate(note.id, { spaceId: to.id })
        .then(() => moved.offer({ note, to: to.name }))
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load, moved],
  );

  const undoMove = useCallback(() => {
    const offer = moved.offered;
    if (!offer) return;
    moved.clear();
    api
      .notesUpdate(offer.note.id, { spaceId: offer.note.spaceId })
      .catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, moved]);

  const popOut = useCallback(
    (note: Note) => {
      api
        .notesPopOut(note.id)
        .then(() => setError(null))
        .catch((failure: unknown) => setError(toUiError(failure)));
    },
    [api],
  );

  const popIn = useCallback(
    (note: Note) => {
      api.notesPopIn(note.id).catch((failure: unknown) => setError(toUiError(failure)));
    },
    [api],
  );

  const undoDelete = useCallback(() => {
    const note = undo.offered;
    if (!note) return;
    undo.clear();
    api.notesRestore(note.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, undo]);

  const promote = useCallback(
    (note: Note) => {
      setNotes((current) => current.filter((item) => item.id !== note.id));
      api
        .notesPromote(note.id)
        .then((result) => promoted.offer(result))
        .catch((failure: unknown) => {
          setError(toUiError(failure));
          void load();
        });
    },
    [api, load, promoted],
  );

  const undoPromote = useCallback(() => {
    const result = promoted.offered;
    if (!result) return;
    promoted.clear();
    api
      .notesUnpromote(result.note.id, result.doc.id)
      .catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, promoted]);

  const openPromoted = useCallback(() => {
    const result = promoted.offered;
    if (!result) return;
    promoted.clear();
    api.docsOpen(result.doc.id).catch((failure: unknown) => setError(toUiError(failure)));
  }, [api, promoted]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    notes: spaceId ? notes : [],
    loading,
    error,
    lastDeleted: undo.offered,
    create,
    save,
    lastEdited: edited.offered,
    offerEditUndo: edited.offer,
    undoEdit,
    setPinned,
    setColor,
    privacy,
    secrets,
    remove,
    lastMoved: moved.offered,
    move,
    undoMove,
    popOut,
    popIn,
    undoDelete,
    lastPromoted: promoted.offered,
    promote,
    undoPromote,
    openPromoted,
    dismissError,
  };
}
