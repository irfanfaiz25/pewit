import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { EditorToolbar, NOTE_TOOL_GROUPS } from '@/features/docs/editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from '@/features/docs/editor/MarkdownEditor';
import { errorMessageKey, type Note } from '@/lib/ipc/data';
import { DragTitle } from './DragTitle';
import { NOTE_COLORS, noteBackground } from '../noteColors';
import { PrivacyLines } from '../PrivacyLines';
import { SecretLines } from '../SecretLines';
import { useSecretEditor, type SecretOwner } from '../secrets/useSecretEditor';
import type { PoppedNote } from './usePoppedNote';

interface PoppedNoteViewProps {
  popped: PoppedNote;
  onOpenLink: (url: string) => void;
  /** Starts moving the window, when a press on the title moves (15E). */
  onStartDrag: () => void;
}

/**
 * A popped-out note (D-071): a title row the window is dragged by (the traffic lights sit at its
 * start; the title is text sized to its content, so the whole row moves the window, 15E), with the
 * save state, the window's own pin and a menu (colour, put back), and a button for a new note (D-152); then the note's
 * text in the live Markdown editor, and the formatting toolbar.
 */
export function PoppedNoteView({ popped, onOpenLink, onStartDrag }: PoppedNoteViewProps) {
  const { t } = useTranslation();
  const { note, phase, status, error, onTop } = popped;
  const [title, setTitle] = useState<string | null>(null);
  const control = useRef<EditorControl>(null);

  const ready = phase === 'ready' && note !== null;
  const { startNew } = popped;
  useEffect(() => {
    if (!ready) return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.shiftKey || event.altKey || event.ctrlKey) return;
      if (event.key.toLowerCase() !== 'n') return;
      event.preventDefault();
      if (!event.repeat) void startNew();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, startNew]);

  if (phase !== 'ready' || !note) {
    return (
      <main className="bg-card text-ink flex h-full flex-col">
        <div data-tauri-drag-region className="h-9 shrink-0" />
        <p
          role={phase === 'loading' ? 'status' : 'alert'}
          className="text-ink-2 px-4 py-2 text-[13px]"
        >
          {phase === 'loading'
            ? t('noteWindow.opening')
            : phase === 'gone'
              ? t('noteWindow.gone')
              : t(error ? errorMessageKey(error) : 'errors.unknown', {
                  defaultValue: t('errors.unknown'),
                })}
        </p>
      </main>
    );
  }

  const shownTitle = title ?? note.title;
  return (
    <main
      className="bg-card text-ink flex h-full flex-col"
      style={{ background: noteBackground(note.color) }}
      data-color={note.color}
    >
      {/* The traffic lights take the first 76 points of this row. */}
      <header
        data-tauri-drag-region
        className="flex h-9 shrink-0 items-center gap-0.5 pr-2 pl-[76px]"
      >
        <DragTitle
          value={shownTitle}
          placeholder={t('notes.untitled')}
          label={t('noteWindow.title')}
          renameLabel={t('noteWindow.rename', {
            title: shownTitle.trim() ? shownTitle : t('notes.untitled'),
          })}
          onChange={(value) => {
            setTitle(value);
            popped.edit({ title: value });
          }}
          onDone={() => setTitle(null)}
          onEnter={() => control.current?.focus()}
          onStartDrag={onStartDrag}
        />
        {note.private && (
          <span title={t('notes.private.label')} className="text-ink-2 shrink-0">
            <Icon name="lock" size="sm" />
            <span className="sr-only">{t('notes.private.label')}</span>
          </span>
        )}
        {/* The free part of the row: it moves the window (and zooms it on a double-click). */}
        <span data-tauri-drag-region className="min-w-3 flex-1 self-stretch" />
        <p
          data-tauri-drag-region
          role="status"
          aria-live="polite"
          className={`shrink-0 font-mono text-[10px] ${status === 'error' ? 'text-warning' : 'text-ink-3'}`}
        >
          {status === 'saving'
            ? t('noteWindow.saving')
            : status === 'error'
              ? t('noteWindow.unsaved')
              : ''}
        </p>
        <IconButton
          icon="plus"
          size="sm"
          label={t('noteWindow.new')}
          tip={`${t('noteWindow.new')} (⌘N)`}
          aria-keyshortcuts="Meta+N"
          onClick={() => void startNew()}
        />
        <IconButton
          icon="pin"
          size="sm"
          label={t(onTop ? 'noteWindow.unpin' : 'noteWindow.pin')}
          pressed={onTop}
          onClick={() => popped.setOnTop(!onTop)}
        />
        <DropdownMenu
          label={t('noteWindow.more')}
          align="end"
          items={[
            {
              key: 'color',
              label: t('notes.menu.color'),
              items: NOTE_COLORS.map((color) => ({
                key: color,
                label: t(`notes.colors.${color}`),
                checked: note.color === color,
                swatch: noteBackground(color) ?? 'var(--bg-card)',
                onSelect: () => popped.setColor(color),
              })),
            },
            {
              key: 'private',
              label: t(note.private ? 'notes.private.stop' : 'notes.private.start'),
              onSelect: () => popped.privacy.set(note, !note.private),
            },
            {
              key: 'putBack',
              label: t('noteWindow.putBack'),
              separatorBefore: true,
              onSelect: () => void popped.putBack(),
            },
          ]}
          className="text-ink-2 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md"
        >
          <Icon name="more" size="sm" />
        </DropdownMenu>
      </header>

      <PrivacyLines privacy={popped.privacy} className="mx-3 mb-1" />
      <SecretLines
        secrets={popped.secrets}
        onPrivate={(one) => popped.privacy.set(one, true)}
        className="mx-3 mb-1"
      />

      {error && (status === 'error' || !popped.privacy.asking) && (
        <p role="alert" className="text-warning px-4 pb-1 text-[12px]">
          {t(errorMessageKey(error), { defaultValue: t('errors.unknown') })}
        </p>
      )}

      {popped.newProblem && (
        <div
          role="alert"
          className="border-line text-ink mx-3 mb-1 flex shrink-0 items-start gap-1 rounded-md border py-1 pr-1 pl-2.5 text-[12px]"
        >
          <div className="min-w-0 flex-1 py-0.5">
            <p>{t(`noteWindow.${popped.newProblem}`)}</p>
            {popped.newProblem === 'full' && (
              <button
                type="button"
                onClick={() => void startNew(true)}
                className="text-clay-text text-left font-semibold hover:underline"
              >
                {t('noteWindow.replace')}
              </button>
            )}
          </div>
          <IconButton
            icon="close"
            size="sm"
            label={t('noteWindow.dismiss')}
            onClick={() => {
              popped.dismissNewProblem();
              control.current?.focus();
            }}
          />
        </div>
      )}

      <PoppedText
        key={popped.version}
        popped={popped}
        note={note}
        control={control}
        onOpenLink={onOpenLink}
      />
      <EditorToolbar
        editor={control}
        size="sm"
        groups={NOTE_TOOL_GROUPS}
        className="shrink-0 px-3 py-1"
      />
    </main>
  );
}

interface PoppedTextProps {
  popped: PoppedNote;
  note: Note;
  control: RefObject<EditorControl | null>;
  onOpenLink: (url: string) => void;
}

/** The text of the note; made again when it was changed elsewhere. */
function PoppedText({ popped, note, control, onOpenLink }: PoppedTextProps) {
  const { t } = useTranslation();
  const owner: SecretOwner = {
    ...{ noteId: note.id, ids: note.secrets },
    ...{ secrets: popped.secrets, keep: popped.flush },
  };
  const { extension, field } = useSecretEditor(owner, control);
  return (
    <>
      <div className="min-h-0 flex-1 px-4">
        <MarkdownEditor
          ref={control}
          variant="pane"
          extension={extension}
          initialText={note.body}
          onChange={(body) => popped.edit({ body })}
          onSubmit={() => void popped.flush()}
          label={t('notes.bodyLabel')}
          placeholder={t('notes.bodyPlaceholder')}
          taskLabel={t('editor.task')}
          linkHint={t('editor.linkHint')}
          onOpenLink={onOpenLink}
        />
      </div>
      {field && <div className="shrink-0 px-4 py-1">{field}</div>}
    </>
  );
}
