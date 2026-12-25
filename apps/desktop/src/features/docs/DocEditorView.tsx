import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '@/lib/ipc/data';
import { IconButton } from '@/components/ui/IconButton';
import { EditorToolbar } from './editor/EditorToolbar';
import { MarkdownEditor, type EditorControl } from './editor/MarkdownEditor';
import { ShareMenu } from '@/features/share/ShareMenu';
import type { SharesControl } from '@/features/share/useShares';
import { ExportMenu } from './export/ExportMenu';
import type { DocExport } from './export/useDocExport';
import type { DocEditor } from './useDocEditor';

interface DocEditorViewProps {
  editor: DocEditor;
  /** Closes the window without saving; offered when saving cannot go on. */
  onDiscard: () => void;
  /** Opens a web address in the browser (Cmd+click on a link). */
  onOpenLink: (url: string) => void;
  /** Taking the doc out of Pewit: save a copy, copy as Markdown or rich text, reading view and PDF. */
  exporter: DocExport;
  /** The links to shared docs and notes; the Share menu is there only when this is given. */
  shares?: SharesControl;
}

/** The editor of one doc: its title and file, the save state, a prompt when saving is blocked, and the text. */
export function DocEditorView({
  editor,
  onDiscard,
  onOpenLink,
  exporter,
  shares,
}: DocEditorViewProps) {
  const { t } = useTranslation();
  const { doc, status, phase } = editor;
  const [title, setTitle] = useState<string | null>(null);
  const shownTitle = title ?? doc?.title ?? '';
  // Escape gives up the edit; the blur that follows must not save it.
  const cancelled = useRef(false);
  const control = useRef<EditorControl>(null);

  // ⌘F works from anywhere in the window; in the text the editor has already taken it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.metaKey || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'f') return;
      event.preventDefault();
      control.current?.find();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const commitTitle = async () => {
    const next = title?.trim();
    setTitle(null);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (!next || !doc || next === doc.title) return;
    await editor.rename(next);
  };

  return (
    <main className="bg-paper text-ink flex h-full flex-col">
      <header className="border-line flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-3">
        {/* The title keeps at least 220px; the actions go on a second line when they leave it less. */}
        <div className="min-w-0 flex-[1_1_220px]">
          <input
            value={shownTitle}
            maxLength={200}
            disabled={phase !== 'ready'}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              else if (event.key === 'Escape') {
                event.stopPropagation();
                cancelled.current = true;
                setTitle(null);
                event.currentTarget.blur();
              }
            }}
            aria-label={t('editor.title')}
            className="w-full truncate bg-transparent font-serif text-[20px] font-semibold outline-none"
          />
          {doc && (
            <p className="text-ink-2 truncate font-mono text-[11px]">
              {t('docs.path', { path: doc.path })}
            </p>
          )}
        </div>
        <div className="flex max-w-full min-w-0 items-center gap-3">
          {exporter.note && (
            <p
              role={exporter.note.kind === 'error' ? 'alert' : 'status'}
              className={`font-mono text-[11px] ${
                exporter.note.kind === 'error' ? 'text-warning' : 'text-ink-2'
              }`}
            >
              {exporter.note.kind === 'error'
                ? t(`export.errors.${exporter.note.key}`)
                : t(`export.notes.${exporter.note.key}`, { name: exporter.note.name })}
            </p>
          )}
          {shares && doc && (
            <ShareMenu
              kind="doc"
              itemId={doc.id}
              title={doc.title}
              shares={shares}
              disabled={phase !== 'ready'}
            />
          )}
          <ExportMenu exporter={exporter} disabled={phase !== 'ready'} />
          <p
            role="status"
            aria-live="polite"
            className={`shrink-0 font-mono text-[11px] ${
              status === 'saved' || status === 'saving' ? 'text-ink-2' : 'text-warning'
            }`}
          >
            {phase === 'ready' ? t(`editor.status.${status}`) : ''}
          </p>
        </div>
      </header>

      {status === 'conflict' && (
        <div
          role="alert"
          className="bg-sunken flex flex-wrap items-center gap-3 px-6 py-2.5 text-[13px]"
        >
          <span className="min-w-0 flex-1">{t('editor.conflict.message')}</span>
          <button
            type="button"
            onClick={() => void editor.reload()}
            className="text-clay-text font-semibold"
          >
            {t('editor.conflict.reload')}
          </button>
          <button
            type="button"
            onClick={() => void editor.keepMine()}
            className="text-clay-text font-semibold"
          >
            {t('editor.conflict.keepMine')}
          </button>
        </div>
      )}

      {(status === 'missing' || status === 'error') && (
        <div
          role="alert"
          className="bg-sunken flex flex-wrap items-center gap-3 px-6 py-2.5 text-[13px]"
        >
          <span className="min-w-0 flex-1">
            {status === 'missing'
              ? t('editor.missing')
              : editor.error
                ? t(errorMessageKey(editor.error), { defaultValue: t('errors.unknown') })
                : t('errors.storage')}
          </span>
          <button type="button" onClick={onDiscard} className="text-clay-text font-semibold">
            {t('editor.discard')}
          </button>
        </div>
      )}

      {phase === 'ready' && (
        <div className="border-line flex shrink-0 items-center border-b px-5 py-1">
          <EditorToolbar editor={control} className="flex-1" />
          <IconButton
            icon="search"
            label={t('find.label')}
            tip={`${t('find.label')} (⌘F)`}
            aria-keyshortcuts="Meta+F"
            onClick={() => control.current?.find()}
          />
        </div>
      )}

      <div className="min-h-0 flex-1">
        {phase === 'loading' && <p className="text-ink-2 px-6 py-4">{t('editor.opening')}</p>}
        {phase === 'failed' && (
          <p role="alert" className="text-warning px-6 py-4">
            {editor.error
              ? t(errorMessageKey(editor.error), { defaultValue: t('errors.unknown') })
              : t('errors.unknown')}
          </p>
        )}
        {phase === 'ready' && (
          <MarkdownEditor
            key={editor.version}
            ref={control}
            initialText={editor.initialText}
            onChange={editor.onChange}
            label={t('editor.text')}
            taskLabel={t('editor.task')}
            linkHint={t('editor.linkHint')}
            onOpenLink={onOpenLink}
          />
        )}
      </div>
    </main>
  );
}
