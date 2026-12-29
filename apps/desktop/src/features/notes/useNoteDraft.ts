import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '@/lib/ipc/data';

/** How long after the last key an open note is saved. */
export const SAVE_AFTER_MS = 800;

export interface NoteFields {
  title: string;
  body: string;
}

const same = (a: NoteFields, b: NoteFields) => a.title === b.title && a.body === b.body;
const blank = ({ title, body }: NoteFields) => !title.trim() && !body.trim();

export interface NoteDraft extends NoteFields {
  setTitle: (title: string) => void;
  setBody: (body: string) => void;
  /** Saves what is not saved yet. False when it could not be; it is kept and tried again with the next change or call. */
  flush: () => Promise<boolean>;
  /** What the note said when it was opened. */
  before: NoteFields;
  /** Whether it says something else now, and whether nothing is left of it. */
  state: () => { changed: boolean; emptied: boolean };
}

/**
 * The words of an open note (D-182). They are saved a moment after the last key and when the window loses the keyboard, so
 * whatever takes the note away loses nothing. A note without a word is not saved: what becomes of it is decided when it is
 * left.
 */
export function useNoteDraft(
  note: Note,
  save: (fields: NoteFields) => Promise<boolean>,
): NoteDraft {
  const [before] = useState<NoteFields>({ title: note.title, body: note.body });
  const [fields, setFields] = useState(before);
  const now = useRef(before);
  const stored = useRef(before);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** One save at a time, in order, so an older text never lands on a newer one. */
  const line = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveNow = useRef(save);
  useEffect(() => {
    saveNow.current = save;
  }, [save]);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      const next = now.current;
      if (same(next, stored.current) || blank(next)) return true;
      const done = await saveNow.current(next);
      if (done) stored.current = next;
      return done;
    });
    return line.current;
  }, []);

  const change = useCallback(
    (part: Partial<NoteFields>) => {
      now.current = { ...now.current, ...part };
      setFields(now.current);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onBlur = () => void flush();
    // ⌘ comes just before the Q of ⌘Q, which ends the app without asking the page.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Meta') void flush();
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey, true);
      clearTimeout(timer.current);
    };
  }, [flush]);

  return {
    ...fields,
    before,
    setTitle: useCallback((title: string) => change({ title }), [change]),
    setBody: useCallback((body: string) => change({ body }), [change]),
    flush,
    state: useCallback(
      () => ({
        changed: !same(now.current, before),
        emptied: blank(now.current) && !blank(before),
      }),
      [before],
    ),
  };
}
