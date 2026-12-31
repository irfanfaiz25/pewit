import { Transaction, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorControl } from '@/features/docs/editor/MarkdownEditor';
import { forgetHistory } from '@/features/docs/editor/undoHistory';
import type { NoteSecrets } from '../useNoteSecrets';
import { reference, referencesIn } from './references';
import { knownSecrets, secretAdded, secretText } from './secretText';
import { SecretField } from './SecretField';

/** The note whose text is open. */
export interface SecretOwner {
  noteId: string;
  /** The ids of its secrets when it was opened. */
  ids: readonly string[];
  secrets: NoteSecrets;
  /** Saves the text as it is now, and lets go of how it was before. False when it could not be saved. */
  keep: () => Promise<boolean>;
}

/** The selection without the spaces around it. */
function chosen(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  const value = text.trim();
  const start = from + text.indexOf(value);
  return { value, from: start, to: start + value.length };
}

/**
 * Puts a reference where the value is (or, for one that was typed in the field, at the cursor), once the value is stored. No
 * step of undo brings the value back. False when the value is not in the note as a secret now.
 */
async function hide(view: EditorView, owner: SecretOwner, value: string, at: number | null) {
  const id = await owner.secrets.add(owner.noteId, value);
  if (id === null) return false;
  if (!view.dom.isConnected) {
    // A selected one still stands in the note; a typed one stands nowhere.
    if (at === null) owner.secrets.say({ kind: 'missed' });
    return false;
  }
  const { state } = view;
  const { main } = state.selection;
  let from = main.from;
  let to = main.to;
  if (at !== null) {
    // It may have moved while it was stored.
    from =
      state.sliceDoc(at, at + value.length) === value ? at : state.doc.toString().indexOf(value);
    if (from < 0) return false;
    to = from + value.length;
  }
  const insert = reference(id);
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    effects: secretAdded.of(id),
    annotations: Transaction.addToHistory.of(false),
    scrollIntoView: true,
  });
  forgetHistory(view);
  if (await owner.keep()) await owner.secrets.settle(owner.noteId, [{ id, value }]);
  return true;
}

/** Secret text for the editor of a note: what to give the editor, and the field to type one in. */
export function useSecretEditor(
  owner: SecretOwner | undefined,
  control: RefObject<EditorControl | null>,
): { extension: Extension | undefined; field: ReactNode } {
  const { t } = useTranslation();
  const [typing, setTyping] = useState<EditorView | null>(null);
  const latest = useRef(owner);
  useEffect(() => {
    latest.current = owner;
  }, [owner]);

  // `latest` is only read by what the editor calls back later, never while this is drawn.
  // eslint-disable-next-line react-hooks/refs
  const [extension] = useState(() => {
    if (!owner) return undefined;
    const { noteId, ids } = owner;
    // The editor calls these long after this render.
    const now = () => latest.current ?? owner;
    return secretText(
      ids,
      {
        secret: t('notes.secret.label'),
        show: t('notes.secret.show'),
        hide: t('notes.secret.hide'),
        copy: t('notes.secret.copy'),
      },
      {
        make: (view) => {
          const { value, from } = chosen(view);
          if (!value) setTyping(view);
          else if (referencesIn(value, knownSecrets(view.state)).length > 0) {
            now().secrets.say({ kind: 'nested' });
          } else void hide(view, now(), value, from);
          return true;
        },
        read: (id) => now().secrets.read(noteId, id),
        copy: (id) => now().secrets.copy(noteId, id),
        onAway: (callback) => now().secrets.onAway(callback),
      },
    );
  });

  const done = () => {
    setTyping(null);
    control.current?.focus();
  };
  return {
    extension,
    field: typing && owner && (
      <SecretField
        onSave={async (value) => {
          // It stands only in the field until it is stored.
          if (await hide(typing, owner, value, null)) done();
        }}
        onCancel={done}
      />
    ),
  };
}
