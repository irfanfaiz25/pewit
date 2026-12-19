import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { EditorToolbar } from '@/features/docs/editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from '@/features/docs/editor/MarkdownEditor';
import { errorMessageKey } from '@/lib/ipc/data';
import { DragTitle } from './DragTitle';
import { NOTE_COLORS, noteBackground } from '../noteColors';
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
 * save state, the window's own pin and a menu (colour, put back); then the note's
 * text in the live Markdown editor, and the formatting toolbar.
 */
export function PoppedNoteView({ popped, onOpenLink, onStartDrag }: PoppedNoteViewProps) {
  const { t } = useTranslation();
  const { note, phase, status, error, onTop } = popped;
  const [title, setTitle] = useState<string | null>(null);
  const control = useRef<EditorControl>(null);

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
        className="flex h-9 shrink-0 items-center gap-1 pr-2 pl-[76px]"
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

      {status === 'error' && error && (
        <p role="alert" className="text-warning px-4 pb-1 text-[12px]">
          {t(errorMessageKey(error), { defaultValue: t('errors.unknown') })}
        </p>
      )}

      <div className="min-h-0 flex-1 px-4">
        <MarkdownEditor
          key={popped.version}
          ref={control}
          variant="pane"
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
      <EditorToolbar editor={control} size="sm" className="shrink-0 px-3 py-1" />
    </main>
  );
}
