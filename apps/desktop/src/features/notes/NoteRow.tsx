import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Note } from '@/lib/ipc/data';

interface NoteRowProps {
  note: Note;
  /** Saves the edit; resolves true when it was saved. */
  onSave: (fields: { title: string; body: string }) => Promise<boolean>;
  onPin: (pinned: boolean) => void;
  onDelete: () => void;
}

/** The first non-empty line of a text, for notes that have no title. */
export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .find((line) => line.trim() !== '')
      ?.trim() ?? ''
  );
}

const ICON = {
  'aria-hidden': true,
  viewBox: '0 0 24 24',
  className: 'h-3.5 w-3.5',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const ICON_BUTTON =
  'text-ink-3 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md transition-opacity';

/** One note: a title and a short preview; a click opens it to edit, Cmd+Enter or leaving saves. */
export function NoteRow({ note, onSave, onPin, onDelete }: NoteRowProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const titleInput = useRef<HTMLInputElement>(null);

  // Opening a note puts the cursor in it.
  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  const heading = note.title || firstLine(note.body) || t('notes.untitled');
  const preview = note.title ? firstLine(note.body) : '';

  const open = () => {
    setTitle(note.title);
    setBody(note.body);
    setEditing(true);
  };
  const finish = async () => {
    if (await onSave({ title, body })) setEditing(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setEditing(false);
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void finish();
    }
  };

  if (editing) {
    return (
      <li className="bg-card border-line flex flex-col gap-1.5 rounded-lg border p-3">
        <input
          ref={titleInput}
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t('notes.titleLabel')}
          placeholder={t('notes.titleLabel')}
          className="text-ink placeholder:text-ink-3 bg-transparent text-[14px] font-semibold outline-none"
        />
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t('notes.bodyLabel')}
          placeholder={t('notes.bodyPlaceholder')}
          rows={4}
          className="text-ink placeholder:text-ink-3 resize-none bg-transparent text-[13px] outline-none"
        />
        <div className="flex items-center justify-between">
          <span className="text-ink-3 font-mono text-[10px]">{t('notes.saveHint')}</span>
          <button
            type="button"
            onClick={() => void finish()}
            className="text-clay-text text-[12px] font-semibold"
          >
            {t('notes.done')}
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="group bg-card border-line flex items-start gap-2 rounded-lg border px-3 py-2.5">
      <button
        type="button"
        onClick={open}
        aria-label={t('notes.edit', { title: heading })}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate text-[14px] font-semibold">{heading}</span>
        {preview && <span className="text-ink-2 block truncate text-[12px]">{preview}</span>}
      </button>
      <button
        type="button"
        aria-pressed={note.pinned}
        aria-label={t(note.pinned ? 'notes.unpin' : 'notes.pin', { title: heading })}
        title={t(note.pinned ? 'notes.unpinTip' : 'notes.pinTip')}
        onClick={() => onPin(!note.pinned)}
        className={`${ICON_BUTTON} ${
          note.pinned
            ? 'text-clay-text'
            : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
        }`}
      >
        <svg {...ICON} fill={note.pinned ? 'currentColor' : 'none'}>
          <path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={t('notes.delete', { title: heading })}
        title={t('notes.deleteTip')}
        onClick={onDelete}
        className={`${ICON_BUTTON} opacity-0 group-focus-within:opacity-100 group-hover:opacity-100`}
      >
        <svg {...ICON}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </li>
  );
}
