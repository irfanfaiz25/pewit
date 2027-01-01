import { useCallback, useEffect, useRef, useState } from 'react';
import { useReloadOnChange } from '@/features/data/useReloadOnChange';
import { useNoteSecrets, type NoteSecrets } from '../useNoteSecrets';
import { useNotePrivacy, type NotePrivacy } from '../useNotePrivacy';
import { toUiError, type DataApi, type Note, type NoteColor, type UiError } from '@/lib/ipc/data';

/** Typing is saved this long after the last key, and at once on Cmd+Enter or close. */
export const SAVE_DELAY_MS = 600;

export type PoppedPhase = 'loading' | 'ready' | 'gone' | 'failed';
/** Why there is no new note: three are out already, or it did not work. */
export type NewNoteProblem = 'full' | 'failed';
export type PoppedStatus = 'saved' | 'dirty' | 'saving' | 'error';

export interface PoppedNote {
  note: Note | null;
  phase: PoppedPhase;
  status: PoppedStatus;
  error: UiError | null;
  /** Changes when the text was changed elsewhere: mount the editor again with `note.body`. */
  version: number;
  onTop: boolean;
  /** The title or the body as typed; saved after a short pause. */
  edit: (fields: { title?: string; body?: string }) => void;
  /** Saves what is typed now; resolves true when nothing is left unsaved. */
  flush: () => Promise<boolean>;
  setColor: (color: NoteColor) => void;
  /** Making it private (D-199). */
  privacy: NotePrivacy;
  /** Text in it only the person sees (D-200). */
  secrets: NoteSecrets;
  setOnTop: (onTop: boolean) => void;
  /** Saves, then puts the note back in the list (the window closes). */
  putBack: () => Promise<void>;
  /** A new note in a window of its own (D-152); with `replace` in the place of this one, which is saved first. */
  startNew: (replace?: boolean) => Promise<void>;
  newProblem: NewNoteProblem | null;
  dismissNewProblem: () => void;
}

/**
 * The note of a popped-out window (D-071): loads it, saves typing after a pause, follows changes
 * made in the panel while nothing is unsaved here, and handles its colour, pin, putting back and new notes.
 */
export function usePoppedNote(api: DataApi, noteId: string, startOnTop: boolean): PoppedNote {
  const [note, setNote] = useState<Note | null>(null);
  const [phase, setPhase] = useState<PoppedPhase>('loading');
  const [status, setStatus] = useState<PoppedStatus>('saved');
  const [error, setError] = useState<UiError | null>(null);
  const [version, setVersion] = useState(0);
  const [onTop, setOnTopState] = useState(startOnTop);
  const privacy = useNotePrivacy(api, setError);
  const secrets = useNoteSecrets(api, setError);
  // What is typed and not yet saved, and the note it was typed on.
  const pending = useRef<{ title?: string; body?: string } | null>(null);
  const shown = useRef<Note | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef<Promise<boolean> | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.notesGet(noteId);
      // Typing wins: a change from elsewhere is taken only when nothing here is unsaved.
      if (pending.current) return;
      const before = shown.current;
      if (before && before.body !== next.body) setVersion((value) => value + 1);
      shown.current = next;
      setNote(next);
      setPhase('ready');
    } catch (failure) {
      const problem = toUiError(failure);
      setPhase(problem.code === 'not_found' ? 'gone' : 'failed');
      setError(problem);
    }
  }, [api, noteId]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  useReloadOnChange(
    api,
    useCallback(() => void load(), [load]),
  );

  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (saving.current) await saving.current;
    const fields = pending.current;
    if (!fields) return true;
    pending.current = null;
    // Known here already: the change event of this save must not count as a change from elsewhere.
    if (shown.current) shown.current = { ...shown.current, ...fields };
    setStatus('saving');
    const attempt = api
      .notesUpdate(noteId, fields)
      .then((saved) => {
        // Typed again while this was on its way: that is saved next, keep showing it as typed.
        if (!pending.current) {
          shown.current = saved;
          setNote(saved);
          setStatus('saved');
        }
        setError(null);
        return true;
      })
      .catch((failure: unknown) => {
        // Keep the text to try again, merged under anything typed since.
        pending.current = { ...fields, ...pending.current };
        setStatus('error');
        setError(toUiError(failure));
        return false;
      });
    saving.current = attempt;
    const done = await attempt;
    saving.current = null;
    return done && !pending.current;
  }, [api, noteId]);

  const edit = useCallback(
    (fields: { title?: string; body?: string }) => {
      pending.current = { ...pending.current, ...fields };
      setStatus('dirty');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
    },
    [save],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  // The person went on to something else: a good moment to say that this looks like a password.
  const { closed } = secrets;
  useEffect(() => {
    const onBlur = () =>
      void save().then((done) => {
        if (done && shown.current) closed(shown.current);
      });
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [save, closed]);

  const setColor = useCallback(
    (color: NoteColor) => {
      setNote((current) => (current ? { ...current, color } : current));
      api.notesSetColor(noteId, color).catch((failure: unknown) => {
        setError(toUiError(failure));
        void load();
      });
    },
    [api, noteId, load],
  );

  const setOnTop = useCallback(
    (next: boolean) => {
      setOnTopState(next);
      api.noteWindowSetOnTop(noteId, next).catch((failure: unknown) => {
        setOnTopState(!next);
        setError(toUiError(failure));
      });
    },
    [api, noteId],
  );

  const putBack = useCallback(async () => {
    if (!(await save())) return;
    try {
      await api.notesPutAway(noteId);
    } catch (failure) {
      setError(toUiError(failure));
    }
  }, [api, noteId, save]);

  const [newProblem, setNewProblem] = useState<NewNoteProblem | null>(null);
  const starting = useRef(false);
  const startNew = useCallback(
    async (replace = false) => {
      // One at a time: a held key or a double click makes one note.
      if (starting.current) return;
      starting.current = true;
      try {
        // An unsaved note keeps its window, which says so already.
        if (replace && !(await save())) return;
        setNewProblem(null);
        await api.noteWindowNew(noteId, replace);
      } catch (failure) {
        const problem = toUiError(failure);
        const full = problem.code === 'invalid' && problem.reason === 'too_many';
        setNewProblem(full ? 'full' : 'failed');
      } finally {
        starting.current = false;
      }
    },
    [api, noteId, save],
  );
  const dismissNewProblem = useCallback(() => setNewProblem(null), []);
  useEffect(() => {
    const unlisten = api.onNotesFull(() => setNewProblem('full'));
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [api]);

  return {
    note,
    phase,
    status,
    error,
    version,
    onTop,
    edit,
    flush: save,
    setColor,
    privacy,
    secrets,
    setOnTop,
    putBack,
    startNew,
    newProblem,
    dismissNewProblem,
  };
}
