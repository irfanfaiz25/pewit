import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { AddLine } from '@/components/ui/AddLine';
import { noteSharing } from '@/features/share/noteSharing';
import { shareErrorKey } from '@/features/share/shareErrors';
import { ShareDialog } from '@/features/share/ShareDialog';
import type { SharesControl } from '@/features/share/useShares';
import { usePanelSize, type PanelSize } from '@/features/panel/panelSize';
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

const COLUMNS: Record<PanelSize, string> = {
  wide: 'grid-cols-3',
  medium: 'grid-cols-2',
  narrow: 'grid-cols-1',
};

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
  const size = usePanelSize();
  const { notes, error, lastDeleted, lastPromoted } = state;
  /** The note the Share dialog is open for. */
  const [sharing, setSharing] = useState<Note | null>(null);
  const [extending, setExtending] = useState<Note | null>(null);
  const shownError = error ?? reminders.error ?? shares?.error ?? null;

  return (
    <>
      <h2 className="sr-only">{t('notes.title')}</h2>
      <ul aria-label={t('notes.title')} className={`note-grid ${COLUMNS[size]}`}>
        {notes.length === 0 && !state.loading ? (
          <li className="text-ink-2 col-span-full py-3 text-[14px]">{t('notes.empty')}</li>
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
        <ActionLine actions={[{ label: t('notes.undo'), onSelect: state.undoDelete }]}>
          {t('notes.deleted', { title: lastDeleted.title || t('notes.untitled') })}
        </ActionLine>
      )}

      {state.lastMoved && (
        <ActionLine actions={[{ label: t('notes.undo'), onSelect: state.undoMove }]}>
          {t('notes.moved', {
            title: state.lastMoved.note.title || t('notes.untitled'),
            space: state.lastMoved.to,
          })}
        </ActionLine>
      )}

      {lastPromoted && (
        <ActionLine
          actions={[
            { label: t('notes.openDoc'), onSelect: state.openPromoted },
            { label: t('notes.undo'), onSelect: state.undoPromote },
          ]}
        >
          {t('notes.promoted', { title: lastPromoted.doc.title })}
        </ActionLine>
      )}

      <div className="mt-auto shrink-0 pt-3">
        {reveal(
          7,
          <AddLine
            label={t('notes.add')}
            placeholder={t(
              size === 'narrow' ? 'notes.addPlaceholderShort' : 'notes.addPlaceholder',
            )}
            error={
              shownError ? t(shareErrorKey(shownError), { defaultValue: t('errors.unknown') }) : ''
            }
            onAdd={state.create}
          />,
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
