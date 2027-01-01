import { useCallback, useMemo, useState } from 'react';
import { useUndoOffer } from '@/features/data/useUndoOffer';
import { toUiError, type DataApi, type Note, type UiError } from '@/lib/ipc/data';

export interface NotePrivacy {
  /** Makes a note private, or stops that (D-199). One with a live link is asked about first. */
  set: (note: Note, on: boolean) => void;
  /** The note whose link has to go first, and whether removing it was tried and did not work. */
  asking: { note: Note; failed: boolean } | null;
  removeLink: () => void;
  keepLink: () => void;
  /** The note that was just made private; offered for a few seconds, to undo. */
  made: Note | null;
  undo: () => void;
}

/** Making notes private, for the list and for a note in its own window. */
export function useNotePrivacy(api: DataApi, onError: (error: UiError) => void): NotePrivacy {
  const [asking, setAsking] = useState<NotePrivacy['asking']>(null);
  const undoable = useUndoOffer<Note>();
  const { offered: made, offer, clear } = undoable;

  const hide = useCallback(
    (note: Note, endLink: boolean) => {
      api
        .notesSetPrivate(note.id, true, endLink)
        .then(() => {
          setAsking(null);
          offer(note);
        })
        .catch((failure: unknown) => {
          const error = toUiError(failure);
          const linked = error.code === 'invalid' && error.reason === 'already_shared';
          const unreachable = error.code === 'offline' || error.code === 'service';
          if (linked || unreachable) setAsking({ note, failed: unreachable });
          else onError(error);
        });
    },
    [api, offer, onError],
  );

  const show = useCallback(
    (note: Note) => {
      clear();
      api
        .notesSetPrivate(note.id, false, false)
        .catch((failure: unknown) => onError(toUiError(failure)));
    },
    [api, clear, onError],
  );

  const set = useCallback(
    (note: Note, on: boolean) => (on ? hide(note, false) : show(note)),
    [hide, show],
  );
  const removeLink = useCallback(() => asking && hide(asking.note, true), [asking, hide]);
  const keepLink = useCallback(() => setAsking(null), []);
  const undo = useCallback(() => made && show(made), [made, show]);

  return useMemo(
    () => ({ set, asking, removeLink, keepLink, made, undo }),
    [set, asking, removeLink, keepLink, made, undo],
  );
}
