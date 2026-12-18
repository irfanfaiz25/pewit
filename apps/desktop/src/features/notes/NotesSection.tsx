import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyHint } from '@/components/ui/KeyHint';
import { noteSharing } from '@/features/share/noteSharing';
import { shareErrorKey } from '@/features/share/shareErrors';
import { ShareDialog } from '@/features/share/ShareDialog';
import type { SharesControl } from '@/features/share/useShares';
import { usePanelSize } from '@/features/panel/panelSize';
import type { RemindersState } from '@/features/reminders/useReminders';
import type { LocalNow } from '@/features/todos/due';
import type { Note, Space } from '@/lib/ipc/data';
import { NoteRow, firstLine } from './NoteRow';
import type { NotesState } from './useNotes';

interface NotesSectionProps {
  state: NotesState;
  reminders: RemindersState;
  /** All Spaces, for "Move to…". */
  spaces?: Space[];
  now: LocalNow;
  /** Lets a panel animate each part in; the default shows the part as it is. */
  reveal?: (index: number, node: ReactNode) => ReactNode;
  /** Turns text of a note into tasks (a preview in the Todos tab first). */
  onMakeTasks?: (text: string) => void;
  /** The links to shared notes; sharing shows in the menu of each note only when this is given. */
  shares?: SharesControl;
}

const plain = (_index: number, node: ReactNode) => node;

/** The notes of the active Space, the undo offer and a line to add a note. Shared by both panels. */
export function NotesSection({
  state,
  reminders,
  spaces,
  now,
  reveal = plain,
  onMakeTasks,
  shares,
}: NotesSectionProps) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const { notes, error, lastDeleted, lastPromoted } = state;
  const [text, setText] = useState('');
  /** The note the Share dialog is open for. */
  const [sharing, setSharing] = useState<Note | null>(null);
  const [extending, setExtending] = useState<Note | null>(null);
  const shownError = error ?? reminders.error ?? shares?.error ?? null;

  const submit = async () => {
    const line = text.trim();
    if (!line) return;
    if (await state.create(line)) setText('');
  };

  return (
    <>
      {reveal(
        1,
        <div className="flex items-end justify-between">
          <h2 className="font-serif text-[28px] leading-8 italic">{t('notes.title')}</h2>
          <span className="text-ink-2 pb-1 font-mono text-[11px]">
            {t('notes.count', { count: notes.length })}
          </span>
        </div>,
      )}

      <ul
        aria-label={t('notes.title')}
        className="-mx-1 mt-3 flex min-h-0 flex-col gap-2 overflow-y-auto px-1"
      >
        {notes.length === 0 && !state.loading ? (
          <li className="text-ink-2 px-1 py-3 text-[14px]">{t('notes.empty')}</li>
        ) : (
          notes.map((note, index) => (
            <Fragment key={note.id}>
              {reveal(
                2 + Math.min(index, 4),
                <NoteRow
                  note={note}
                  reminder={reminders.forTarget('note', note.id)}
                  now={now}
                  onSave={async (fields, draft) =>
                    (await state.save(note, fields)) &&
                    (await reminders.saveFor({ kind: 'note', id: note.id }, draft))
                  }
                  onPin={(pinned) => state.setPinned(note, pinned)}
                  onDelete={() => state.remove(note)}
                  onPromote={() => state.promote(note)}
                  onMakeTasks={onMakeTasks}
                  onColor={(color) => state.setColor(note, color)}
                  spaces={spaces}
                  onMoveTo={(space) => state.move(note, space)}
                  onPopOut={() => state.popOut(note)}
                  onPopIn={() => state.popIn(note)}
                  sharing={noteSharing(
                    shares,
                    note.id,
                    () => setSharing(note),
                    () => setExtending(note),
                  )}
                />,
              )}
            </Fragment>
          ))
        )}
      </ul>

      {lastDeleted && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">
            {t('notes.deleted', { title: lastDeleted.title || t('notes.untitled') })}
          </span>
          <button
            type="button"
            onClick={state.undoDelete}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('notes.undo')}
          </button>
        </div>
      )}

      {state.lastMoved && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">
            {t('notes.moved', {
              title: state.lastMoved.note.title || t('notes.untitled'),
              space: state.lastMoved.to,
            })}
          </span>
          <button
            type="button"
            onClick={state.undoMove}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('notes.undo')}
          </button>
        </div>
      )}

      {lastPromoted && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">{t('notes.promoted', { title: lastPromoted.doc.title })}</span>
          <span className="ml-3 flex shrink-0 gap-3">
            <button
              type="button"
              onClick={state.openPromoted}
              className="text-clay-text font-semibold"
            >
              {t('notes.openDoc')}
            </button>
            <button
              type="button"
              onClick={state.undoPromote}
              className="text-clay-text font-semibold"
            >
              {t('notes.undo')}
            </button>
          </span>
        </div>
      )}

      <div className="shrink-0 pt-2">
        {reveal(
          7,
          <div>
            <div className="field bg-raised border-line flex h-11 items-center gap-2 rounded-lg border px-4">
              <span aria-hidden="true" className="text-clay-text text-[18px] leading-none">
                +
              </span>
              <input
                value={text}
                maxLength={200}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void submit();
                  }
                }}
                aria-label={t('notes.add')}
                placeholder={t(narrow ? 'notes.addPlaceholderShort' : 'notes.addPlaceholder')}
                className="text-ink placeholder:text-ink-2 min-w-0 flex-1 bg-transparent text-[14px] outline-none"
              />
              {!narrow && <KeyHint>↵</KeyHint>}
            </div>
            <p
              role={error ? 'alert' : 'status'}
              className="text-warning mt-1.5 min-h-4 px-1 font-mono text-[11px]"
            >
              {shownError
                ? t(shareErrorKey(shownError), { defaultValue: t('errors.unknown') })
                : ''}
            </p>
          </div>,
        )}
      </div>

      {shares && extending && shares.forItem('note', extending.id) && (
        <ShareDialog
          kind="note"
          itemId={extending.id}
          title={extending.title || firstLine(extending.body) || t('notes.untitled')}
          shares={shares}
          extend={shares.forItem('note', extending.id)}
          onClose={() => setExtending(null)}
        />
      )}
      {shares && sharing && (
        <ShareDialog
          kind="note"
          itemId={sharing.id}
          title={sharing.title || firstLine(sharing.body) || t('notes.untitled')}
          shares={shares}
          onClose={() => setSharing(null)}
        />
      )}
    </>
  );
}
