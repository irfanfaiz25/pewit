import { useCallback, useEffect, useRef, useState } from 'react';
import { toUiError, type DataApi, type Doc, type UiError } from '@/lib/ipc/data';

/** How long after the last key press the text is saved. */
export const AUTOSAVE_MS = 500;

/** Changes that arrive together (one save is often two events) are looked at once. */
const EXTERNAL_CHECK_MS = 100;

/**
 * - `saved`: the file has what is on screen.
 * - `dirty`: there are changes that are not saved yet (a save is on its way).
 * - `saving`: a save is running.
 * - `conflict`: the file was changed by another program; nothing is saved until the user chooses.
 * - `missing`: the file is gone (deleted or moved); the text stays on screen so it can be copied.
 * - `error`: the save failed (disk full, no access); the next change tries again.
 */
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'conflict' | 'missing' | 'error';

export interface DocEditor {
  /** `loading` until the file has been read; `failed` if it cannot be opened. */
  phase: 'loading' | 'ready' | 'failed';
  doc: Doc | null;
  /** The text the editor starts with. A new `version` means the text was replaced: mount it again. */
  initialText: string;
  version: number;
  status: SaveStatus;
  error: UiError | null;
  onChange: (text: string) => void;
  /** The text as it is on screen right now (saved or not). */
  getText: () => string;
  /** Saves now and resolves when nothing is left to save (or saving is blocked). */
  flush: () => Promise<void>;
  /** After a conflict: drop what is on screen and show the file as it is now. */
  reload: () => Promise<void>;
  /** After a conflict: write what is on screen over the file. */
  keepMine: () => Promise<void>;
  rename: (title: string) => Promise<boolean>;
}

/** Saving is paused in these states, until the user decides. */
const isBlocked = (status: SaveStatus) => status === 'conflict' || status === 'missing';

/**
 * One open doc: loads it, saves it 500 ms after the last change (one save at a time, always with
 * the hash the file had when it was last read or saved), and never overwrites a file that someone
 * else changed.
 */
export function useDocEditor(api: DataApi, id: string): DocEditor {
  const [phase, setPhase] = useState<DocEditor['phase']>('loading');
  const [doc, setDoc] = useState<Doc | null>(null);
  const [initialText, setInitialText] = useState('');
  const [version, setVersion] = useState(0);
  const [status, setStatusState] = useState<SaveStatus>('saved');
  const [error, setError] = useState<UiError | null>(null);

  const statusRef = useRef<SaveStatus>('saved');
  const textRef = useRef('');
  const savedRef = useRef('');
  const hashRef = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);
  const loaded = useRef(false);
  const externalTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setStatus = useCallback((next: SaveStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  /** Puts a freshly read file on screen. */
  const adopt = useCallback((text: string, fresh: Doc) => {
    textRef.current = text;
    savedRef.current = text;
    hashRef.current = fresh.contentHash;
    loaded.current = true;
    setDoc(fresh);
    setInitialText(text);
    setVersion((current) => current + 1);
    statusRef.current = 'saved';
    setStatusState('saved');
  }, []);

  useEffect(() => {
    let active = true;
    api
      .docsRead(id)
      .then((read) => {
        if (!active) return;
        adopt(read.content, read.doc);
        setPhase('ready');
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setError(toUiError(failure));
        setPhase('failed');
      });
    return () => {
      active = false;
    };
  }, [api, id, adopt]);

  const saveOnce = useCallback(async () => {
    const text = textRef.current;
    if (text === savedRef.current) {
      if (!isBlocked(statusRef.current)) setStatus('saved');
      return;
    }
    setStatus('saving');
    try {
      const saved = await api.docsSave(id, text, hashRef.current);
      hashRef.current = saved.contentHash;
      savedRef.current = text;
      setDoc(saved);
      setError(null);
      // Typing went on while the save ran: that part is still to save.
      setStatus(textRef.current === text ? 'saved' : 'dirty');
    } catch (failure) {
      const ui = toUiError(failure);
      if (ui.code === 'conflict') setStatus('conflict');
      else if (ui.code === 'not_found') setStatus('missing');
      else {
        setError(ui);
        setStatus('error');
      }
    }
  }, [api, id, setStatus]);

  /** Starts a save unless one is running; returns the running one otherwise. */
  const start = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const run = saveOnce().finally(() => {
      inFlight.current = null;
      // Changes made during the save get their own save, after the usual pause.
      if (
        textRef.current !== savedRef.current &&
        statusRef.current === 'dirty' &&
        timer.current === undefined
      ) {
        timer.current = setTimeout(() => {
          timer.current = undefined;
          void start();
        }, AUTOSAVE_MS);
      }
    });
    inFlight.current = run;
    return run;
  }, [saveOnce]);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void start();
    }, AUTOSAVE_MS);
  }, [start]);

  const onChange = useCallback(
    (text: string) => {
      textRef.current = text;
      if (isBlocked(statusRef.current)) return; // kept on screen, saved after the user decides
      if (text === savedRef.current) {
        clearTimeout(timer.current);
        timer.current = undefined;
        setStatus('saved');
        return;
      }
      // While a save runs the status stays `saving`; `start` schedules the next one.
      if (statusRef.current !== 'saving') setStatus('dirty');
      if (!inFlight.current) schedule();
    },
    [schedule, setStatus],
  );

  const getText = useCallback(() => textRef.current, []);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    for (;;) {
      if (inFlight.current) {
        await inFlight.current;
        clearTimeout(timer.current);
        timer.current = undefined;
        continue;
      }
      if (textRef.current === savedRef.current || isBlocked(statusRef.current)) return;
      await start();
      // A failed save is not retried in a loop.
      if (statusRef.current === 'error') return;
    }
  }, [start]);

  const reload = useCallback(async () => {
    try {
      const read = await api.docsRead(id);
      adopt(read.content, read.doc);
    } catch (failure) {
      const ui = toUiError(failure);
      if (ui.code === 'not_found') setStatus('missing');
      else {
        setError(ui);
        setStatus('error');
      }
    }
  }, [api, id, adopt, setStatus]);

  const keepMine = useCallback(async () => {
    try {
      // Learn the hash of what is on disk now, then save our text over it, on purpose.
      const read = await api.docsRead(id);
      hashRef.current = read.doc.contentHash;
      savedRef.current = read.content;
      setStatus('dirty');
      clearTimeout(timer.current);
      timer.current = undefined;
      await start();
    } catch (failure) {
      const ui = toUiError(failure);
      if (ui.code === 'not_found') setStatus('missing');
      else {
        setError(ui);
        setStatus('error');
      }
    }
  }, [api, id, start, setStatus]);

  /**
   * Looks at the file after a change reported by the app (another program edited, replaced or
   * deleted it). Our own saves come back here too, and are recognised by their hash.
   */
  const checkExternal = useCallback(async () => {
    if (!loaded.current) return;
    // A save of ours may be running: let it finish, so its result is not taken for someone else's.
    if (inFlight.current) await inFlight.current;
    try {
      const read = await api.docsRead(id);
      setDoc(read.doc); // the title or the file name may have changed
      if (read.doc.contentHash === hashRef.current) return; // nothing new: our own save, or a touch
      if (textRef.current === savedRef.current) {
        // Nothing of ours to lose: show the new text.
        adopt(read.content, read.doc);
      } else {
        // Both sides changed: stop saving and ask.
        clearTimeout(timer.current);
        timer.current = undefined;
        setStatus('conflict');
      }
    } catch (failure) {
      const ui = toUiError(failure);
      if (ui.code === 'not_found') setStatus('missing');
    }
  }, [api, id, adopt, setStatus]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void api
      .onChanged((event) => {
        if (event.entity !== 'doc' || !event.ids.includes(id)) return;
        clearTimeout(externalTimer.current);
        externalTimer.current = setTimeout(() => void checkExternal(), EXTERNAL_CHECK_MS);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      });
    return () => {
      active = false;
      clearTimeout(externalTimer.current);
      unlisten?.();
    };
  }, [api, id, checkExternal]);

  const rename = useCallback(
    async (title: string) => {
      try {
        setDoc(await api.docsRename(id, title));
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      }
    },
    [api, id],
  );

  // Closing the editor never loses the last few words.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void flush();
    },
    [flush],
  );

  return {
    phase,
    doc,
    initialText,
    version,
    status,
    error,
    onChange,
    getText,
    flush,
    reload,
    keepMine,
    rename,
  };
}
