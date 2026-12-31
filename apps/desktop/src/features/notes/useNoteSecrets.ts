import { useCallback, useMemo, useState } from 'react';
import { toUiError, type DataApi, type Note, type UiError } from '@/lib/ipc/data';
import { looksSecret } from './secrets/looksSecret';
import { reference, withoutSecrets } from './secrets/references';

/** What is said or asked about secret text, one thing at a time. */
export type SecretMessage =
  /** Some text was made secret; `link` still shows it as it was. */
  | { kind: 'made'; link: string | null; failed?: 'link' | 'backups' }
  | { kind: 'cleaned' }
  | { kind: 'copied' }
  /** What was selected has a secret in it already. */
  | { kind: 'nested' }
  /** One was typed, and its note was closed before it stood in it. */
  | { kind: 'missed' }
  /** A note that was closed looks like it holds these. */
  | { kind: 'found'; note: Note; values: string[] }
  /** Turning it into a doc leaves its secrets behind. */
  | { kind: 'promote'; note: Note };

/** A value that was just made secret. */
export interface MadeSecret {
  id: string;
  value: string;
}

export interface NoteSecrets {
  /** macOS may be asking who is there (D-210): a panel stays open for that, though it lost the keyboard. */
  asking: boolean;
  message: SecretMessage | null;
  say: (message: SecretMessage) => void;
  dismiss: () => void;
  /** Stores a value; its id, or null when that did not work. */
  add: (noteId: string, value: string) => Promise<string | null>;
  /** Called once the text without the value is saved: cleans up what is left of it, and says what cannot be. */
  settle: (noteId: string, made: readonly MadeSecret[]) => Promise<void>;
  read: (noteId: string, id: string) => Promise<string | null>;
  copy: (noteId: string, id: string) => void;
  onAway: (callback: () => void) => () => void;
  /** A note was closed: offers once to hide what looks like a password. */
  closed: (note: Note) => void;
  /** Makes what was found secret. */
  hideFound: () => void;
  updateLink: () => void;
  replaceBackups: () => void;
}

/** Secret text in notes (D-200), for the list and for a note in its own window. */
export function useNoteSecrets(api: DataApi, onError: (error: UiError) => void): NoteSecrets {
  const [message, setMessage] = useState<SecretMessage | null>(null);
  const dismiss = useCallback(() => setMessage(null), []);
  const fail = useCallback(
    (failure: unknown) => {
      const error = toUiError(failure);
      // The person put the question away: they know.
      if (error.code === 'secret' && error.why === 'cancelled') return;
      onError(error);
    },
    [onError],
  );
  const [asked, setAsked] = useState(0);
  const whileAsking = useCallback(async <T>(answer: Promise<T>) => {
    setAsked((count) => count + 1);
    try {
      return await answer;
    } finally {
      setAsked((count) => count - 1);
    }
  }, []);

  const add = useCallback(
    (noteId: string, value: string) =>
      api.noteSecretAdd(noteId, value).catch((failure: unknown) => {
        fail(failure);
        return null;
      }),
    [api, fail],
  );

  const settle = useCallback(
    async (noteId: string, made: readonly MadeSecret[]) => {
      try {
        let link: string | null = null;
        for (const { id, value } of made) link = await api.noteSecretSettle(noteId, id, value);
        setMessage({ kind: 'made', link });
      } catch (failure) {
        fail(failure);
      }
    },
    [api, fail],
  );

  const read = useCallback(
    (noteId: string, id: string) =>
      whileAsking(api.noteSecretShow(noteId, id)).catch((failure: unknown) => {
        fail(failure);
        return null;
      }),
    [api, fail, whileAsking],
  );

  const copy = useCallback(
    (noteId: string, id: string) => {
      whileAsking(api.noteSecretCopy(noteId, id))
        .then((done) => {
          if (done) setMessage({ kind: 'copied' });
        })
        .catch(fail);
    },
    [api, fail, whileAsking],
  );

  const onAway = useCallback(
    (callback: () => void) => {
      const listening = api.onScreenAway(callback);
      return () => void listening.then((stop) => stop()).catch(() => undefined);
    },
    [api],
  );

  const closed = useCallback(
    (note: Note) => {
      if (note.private) return;
      const values = looksSecret(withoutSecrets(note.body, note.secrets));
      if (values.length === 0) return;
      api
        .noteSecretAsk(note.id)
        .then((ask) => {
          if (ask) setMessage({ kind: 'found', note, values });
        })
        .catch(() => undefined);
    },
    [api],
  );

  const hideFound = useCallback(async () => {
    if (message?.kind !== 'found') return;
    const { note, values } = message;
    setMessage(null);
    try {
      const kept: MadeSecret[] = [];
      for (const value of values) {
        kept.push({ id: await api.noteSecretAdd(note.id, value), value });
      }
      // As it is now: it may have been written in since. One that is gone from it is forgotten after a day.
      let { body } = await api.notesGet(note.id);
      const made = kept.filter(({ id, value }) => {
        if (!body.includes(value)) return false;
        body = body.replaceAll(value, reference(id));
        return true;
      });
      if (made.length === 0) return;
      await api.notesUpdate(note.id, { body });
      await settle(note.id, made);
    } catch (failure) {
      fail(failure);
    }
  }, [api, message, settle, fail]);

  const updateLink = useCallback(() => {
    if (message?.kind !== 'made' || !message.link) return;
    api
      .noteSecretUpdateLink(message.link)
      .then(() => setMessage({ kind: 'made', link: null }))
      .catch(() => setMessage({ ...message, failed: 'link' }));
  }, [api, message]);

  const replaceBackups = useCallback(() => {
    if (message?.kind !== 'made') return;
    const { link } = message;
    api
      .backupsReplace()
      // A link that still shows the old text is not forgotten over it.
      .then(() => setMessage(link ? { kind: 'made', link } : { kind: 'cleaned' }))
      .catch(() => setMessage({ kind: 'made', link, failed: 'backups' }));
  }, [api, message]);

  return useMemo(
    () => ({
      asking: asked > 0,
      message,
      say: setMessage,
      dismiss,
      add,
      settle,
      read,
      copy,
      onAway,
      closed,
      hideFound: () => void hideFound(),
      updateLink,
      replaceBackups,
    }),
    [
      asked,
      message,
      dismiss,
      add,
      settle,
      read,
      copy,
      onAway,
      closed,
      hideFound,
      updateLink,
      replaceBackups,
    ],
  );
}
